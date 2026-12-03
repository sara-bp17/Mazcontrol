const router = require('express').Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { randomUUID } = crypto;
const { enviarCodigoRecuperacion } = require('../services/correo');
const pool = require('../config/tidb');
const { mongoose } = require('../config/mongodb');
const PlantillaGiro = require('../models/PlantillaGiro');
const ProductoExtra = require('../models/ProductoExtra');

const PLANTILLA_RESPALDO = {
  categorias: [
    { nombre: 'Insumos', tipo: 'gasto' },
    { nombre: 'Servicios', tipo: 'gasto' },
    { nombre: 'Renta', tipo: 'gasto' },
    { nombre: 'Sueldos', tipo: 'gasto' },
    { nombre: 'Ventas', tipo: 'ingreso' },
  ],
  productos: [],
};

router.post('/registro', async (req, res) => {
  const { nombre, correo, contrasena, nombreNegocio, giro } = req.body;
  if (!nombre || !correo || !contrasena || !nombreNegocio || !giro) {
    return res.status(400).json({ error: 'Faltan datos' });
  }

  let plantilla = null;
  try {
    if (mongoose.connection.readyState === 1) {
      plantilla =
        (await PlantillaGiro.findOne({ giro }).maxTimeMS(3000)) ||
        (await PlantillaGiro.findOne({ giro: 'Otro' }).maxTimeMS(3000));
    }
  } catch (errMongo) {
    console.warn('MongoDB no disponible en registro, usando plantilla base:', errMongo.message);
  }
  const datosPlantilla = plantilla || PLANTILLA_RESPALDO;

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const negocioId = randomUUID();
    const usuarioId = randomUUID();
    const hash = await bcrypt.hash(contrasena, 10);

    await conn.query(
      'INSERT INTO negocios (id, nombre, giro) VALUES (?,?,?)',
      [negocioId, nombreNegocio, giro]
    );
    await conn.query(
      'INSERT INTO usuarios (id, negocio_id, nombre, correo, contrasena_hash) VALUES (?,?,?,?,?)',
      [usuarioId, negocioId, nombre, correo, hash]
    );

    for (const cat of datosPlantilla.categorias) {
      await conn.query(
        'INSERT INTO categorias (id, negocio_id, nombre, tipo) VALUES (?, ?, ?, ?)',
        [randomUUID(), negocioId, cat.nombre, cat.tipo]
      );
    }

    const extrasParaMongo = [];
    for (const prod of datosPlantilla.productos) {
      const productoId = randomUUID();
      await conn.query(
        'INSERT INTO productos (id, negocio_id, nombre, unidad, costo, precio_venta, stock_actual, stock_minimo) VALUES (?, ?, ?, ?, 0, 0, 0, 0)',
        [productoId, negocioId, prod.nombre, prod.unidad || 'pieza']
      );
      if (prod.campos && Object.keys(prod.campos).length > 0) {
        extrasParaMongo.push({ productoId, negocioId, campos: prod.campos });
      }
    }

    await conn.commit();

    if (extrasParaMongo.length > 0 && mongoose.connection.readyState === 1) {
      ProductoExtra.insertMany(extrasParaMongo).catch(() => {});
    }

    res.status(201).json({ mensaje: 'Cuenta creada', negocioId });
  } catch (e) {
    if (conn) await conn.rollback();
    console.error('Error en /registro:', e.message);
    res.status(500).json({ error: 'No se pudo crear la cuenta' });
  } finally {
    if (conn) conn.release();
  }
});

router.post('/login', async (req, res) => {
  const { correo, contrasena } = req.body;
  try {
    const [filas] = await pool.query('SELECT * FROM usuarios WHERE correo = ?', [correo]);
    const u = filas[0];
    if (!u || !(await bcrypt.compare(contrasena, u.contrasena_hash))) {
      return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
    }
    const token = jwt.sign(
      { usuarioId: u.id, negocioId: u.negocio_id },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );
    res.json({ token, nombre: u.nombre });
  } catch (e) {
    console.error('Error en /login:', e.message);
    res.status(503).json({ error: 'No podemos iniciar sesión en este momento, intenta en unos minutos' });
  }
});

// ---- Recuperación de acceso por código enviado al correo (tabla recuperacion_codigos) ----
const VIGENCIA_MIN = 10;
const MAX_INTENTOS = 5;
const ESPERA_REENVIO_SEG = 60;
const sha256 = (t) => crypto.createHash('sha256').update(t).digest('hex');

router.post('/recuperar/solicitar', async (req, res) => {
  const correo = String(req.body.correo || '').trim().toLowerCase();
  if (!correo) return res.status(400).json({ error: 'Ingresa tu correo' });

  try {
    const [recientes] = await pool.query(
      'SELECT id FROM recuperacion_codigos WHERE correo = ? AND creado_en > (NOW() - INTERVAL ? SECOND) LIMIT 1',
      [correo, ESPERA_REENVIO_SEG]
    );
    if (recientes[0]) {
      return res.status(429).json({ error: 'Espera un minuto antes de pedir otro código' });
    }

    const [filas] = await pool.query('SELECT id FROM usuarios WHERE LOWER(correo) = ?', [correo]);
    if (filas[0]) {
      const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      await pool.query('UPDATE recuperacion_codigos SET usado = 1 WHERE correo = ? AND usado = 0', [correo]);
      await pool.query(
        'INSERT INTO recuperacion_codigos (id, correo, codigo_hash, expira_en) VALUES (?, ?, ?, NOW() + INTERVAL ? MINUTE)',
        [randomUUID(), correo, sha256(codigo), VIGENCIA_MIN]
      );
      await enviarCodigoRecuperacion(correo, codigo);
    }
    // Misma respuesta exista o no el correo, para no revelar qué cuentas existen
    res.json({ mensaje: 'Si el correo está registrado, te enviamos un código de verificación.' });
  } catch (e) {
    console.error('Error en /recuperar/solicitar:', e.message);
    res.status(503).json({ error: 'No pudimos enviar el código, intenta en unos minutos' });
  }
});

router.post('/recuperar/verificar', async (req, res) => {
  const correo = String(req.body.correo || '').trim().toLowerCase();
  const codigo = String(req.body.codigo || '').trim();
  const invalido = { error: 'Código incorrecto o vencido' };

  try {
    const [filas] = await pool.query(
      `SELECT * FROM recuperacion_codigos
       WHERE correo = ? AND usado = 0 AND expira_en > NOW()
       ORDER BY creado_en DESC LIMIT 1`,
      [correo]
    );
    const registro = filas[0];
    if (!registro || registro.intentos >= MAX_INTENTOS) return res.status(400).json(invalido);

    if (sha256(codigo) !== registro.codigo_hash) {
      await pool.query('UPDATE recuperacion_codigos SET intentos = intentos + 1 WHERE id = ?', [registro.id]);
      return res.status(400).json(invalido);
    }

    // Marcar como usado de forma atómica: si dos peticiones llegan a la vez, solo una gana
    const [r] = await pool.query('UPDATE recuperacion_codigos SET usado = 1 WHERE id = ? AND usado = 0', [registro.id]);
    if (r.affectedRows === 0) return res.status(400).json(invalido);

    const [usuarios] = await pool.query('SELECT * FROM usuarios WHERE LOWER(correo) = ?', [correo]);
    const u = usuarios[0];
    if (!u) return res.status(400).json(invalido);

    const token = jwt.sign(
      { usuarioId: u.id, negocioId: u.negocio_id },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );
    res.json({ token, nombre: u.nombre });
  } catch (e) {
    console.error('Error en /recuperar/verificar:', e.message);
    res.status(503).json({ error: 'No podemos iniciar sesión en este momento, intenta en unos minutos' });
  }
});

module.exports = router;