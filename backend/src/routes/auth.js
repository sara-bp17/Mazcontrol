const router = require('express').Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { randomUUID } = crypto;
const { enviarCodigoRecuperacion } = require('../services/correo');
const pool = require('../config/tidb');
const auth = require('../middleware/auth');
const PlantillaGiro = require('../models/PlantillaGiro');
const { GIROS } = require('../config/giros');
const { mongoDisponible, conTimeout } = require('../services/mongoSeguro');
const { encolar, guardarProductoExtra } = require('../services/detalles');
const { correoValido } = require('../services/validaciones');

const MIN_CONTRASENA = 8;

const PLANTILLA_RESPALDO = {
  categorias: [
    { nombre: 'Insumos', tipo: 'gasto' },
    { nombre: 'Servicios', tipo: 'gasto' },
    { nombre: 'Renta', tipo: 'gasto' },
    { nombre: 'Sueldos', tipo: 'gasto' },
    { nombre: 'Ventas', tipo: 'ingreso' },
  ],
  productos: [],
  presupuestoSugerido: 5000,
};

const mesActual = () => new Date().toISOString().slice(0, 7);

function firmarSesion(u) {
  return jwt.sign({ usuarioId: u.id, negocioId: u.negocio_id }, process.env.JWT_SECRET, { expiresIn: '8h' });
}

async function perfilDe(usuarioId) {
  const [f] = await pool.query(
    `SELECT u.id AS usuarioId, u.nombre, u.correo, n.id AS negocioId, n.nombre AS nombreNegocio, n.giro
     FROM usuarios u JOIN negocios n ON n.id = u.negocio_id WHERE u.id = ?`,
    [usuarioId]
  );
  return f[0] || null;
}

// Giros disponibles (lista única del proyecto, pública para la pantalla de registro)
router.get('/giros', (req, res) => res.json(GIROS));

router.post('/registro', async (req, res) => {
  const nombre = String(req.body.nombre || '').trim();
  const correo = String(req.body.correo || '').trim().toLowerCase();
  const contrasena = String(req.body.contrasena || '');
  const nombreNegocio = String(req.body.nombreNegocio || '').trim();
  const giro = String(req.body.giro || '').trim();

  if (!nombre || !correo || !contrasena || !nombreNegocio || !giro) {
    return res.status(400).json({ error: 'Faltan datos' });
  }
  if (!correoValido(correo)) return res.status(400).json({ error: 'El correo no tiene un formato válido' });
  if (contrasena.length < MIN_CONTRASENA) {
    return res.status(400).json({ error: `La contraseña debe tener al menos ${MIN_CONTRASENA} caracteres` });
  }
  if (!GIROS.includes(giro)) return res.status(400).json({ error: 'Selecciona un giro válido' });

  let plantilla = null;
  try {
    if (mongoDisponible()) {
      plantilla =
        (await conTimeout(PlantillaGiro.findOne({ giro }).maxTimeMS(3000))) ||
        (await conTimeout(PlantillaGiro.findOne({ giro: 'Otro' }).maxTimeMS(3000)));
    }
  } catch (errMongo) {
    console.warn('MongoDB no disponible en registro, usando plantilla base:', errMongo.message);
  }
  const datosPlantilla = plantilla || PLANTILLA_RESPALDO;

  let conn;
  try {
    const [dup] = await pool.query('SELECT id FROM usuarios WHERE LOWER(correo) = ? LIMIT 1', [correo]);
    if (dup[0]) return res.status(409).json({ error: 'Ya existe una cuenta con ese correo' });

    conn = await pool.getConnection();
    await conn.beginTransaction();

    const negocioId = randomUUID();
    const usuarioId = randomUUID();
    const hash = await bcrypt.hash(contrasena, 10);

    await conn.query('INSERT INTO negocios (id, nombre, giro) VALUES (?,?,?)', [negocioId, nombreNegocio, giro]);
    await conn.query(
      'INSERT INTO usuarios (id, negocio_id, nombre, correo, contrasena_hash) VALUES (?,?,?,?,?)',
      [usuarioId, negocioId, nombre, correo, hash]
    );

    for (const cat of datosPlantilla.categorias) {
      await conn.query('INSERT INTO categorias (id, negocio_id, nombre, tipo) VALUES (?, ?, ?, ?)', [randomUUID(), negocioId, cat.nombre, cat.tipo]);
    }

    const extrasParaMongo = [];
    for (const prod of datosPlantilla.productos) {
      const productoId = randomUUID();
      await conn.query(
        'INSERT INTO productos (id, negocio_id, nombre, unidad, costo, precio_venta, stock_actual, stock_minimo) VALUES (?, ?, ?, ?, 0, 0, 0, 0)',
        [productoId, negocioId, prod.nombre, prod.unidad || 'pieza']
      );
      if (prod.campos && Object.keys(prod.campos).length > 0) extrasParaMongo.push({ productoId, campos: prod.campos });
    }

    // Presupuesto mensual sugerido por la plantilla del giro (guardado en TiDB)
    await conn.query(
      'INSERT INTO presupuestos (id, negocio_id, categoria_id, mes, monto) VALUES (?, ?, NULL, ?, ?)',
      [randomUUID(), negocioId, mesActual(), datosPlantilla.presupuestoSugerido || PLANTILLA_RESPALDO.presupuestoSugerido]
    );

    // Si MongoDB estaba caído la cuenta se creó con la plantilla de respaldo: se completa después
    if (!plantilla) await encolar('plantilla', negocioId, negocioId, { giro }, conn);

    await conn.commit();

    for (const e of extrasParaMongo) {
      await guardarProductoExtra({ productoId: e.productoId, negocioId, campos: e.campos });
    }

    res.status(201).json({ mensaje: 'Cuenta creada', negocioId });
  } catch (e) {
    if (conn) await conn.rollback();
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Ya existe una cuenta con ese correo' });
    console.error('Error en /registro:', e.message);
    res.status(500).json({ error: 'No se pudo crear la cuenta' });
  } finally {
    if (conn) conn.release();
  }
});

router.post('/login', async (req, res) => {
  const correo = String(req.body.correo || '').trim().toLowerCase();
  const contrasena = String(req.body.contrasena || '');
  try {
    const [filas] = await pool.query('SELECT * FROM usuarios WHERE LOWER(correo) = ?', [correo]);
    const u = filas[0];
    if (!u || !(await bcrypt.compare(contrasena, u.contrasena_hash))) {
      return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
    }
    const perfil = await perfilDe(u.id);
    res.json({ token: firmarSesion(u), ...perfil });
  } catch (e) {
    console.error('Error en /login:', e.message);
    res.status(503).json({ error: 'No podemos iniciar sesión en este momento, intenta en unos minutos' });
  }
});

// GET /api/auth/me -> perfil del usuario y datos del negocio
router.get('/me', auth, async (req, res) => {
  try {
    const perfil = await perfilDe(req.usuario.usuarioId);
    if (!perfil) return res.status(404).json({ error: 'Usuario no encontrado' });
    res.json(perfil);
  } catch (e) {
    console.error('Error en GET /me:', e.message);
    res.status(503).json({ error: 'No se pudo obtener el perfil' });
  }
});

// PUT /api/auth/me -> actualiza nombre, correo, negocio, giro y/o contraseña
router.put('/me', auth, async (req, res) => {
  const { usuarioId, negocioId } = req.usuario;
  const { nombre, correo, nombreNegocio, giro, contrasenaActual, contrasenaNueva } = req.body;

  try {
    const [filas] = await pool.query('SELECT * FROM usuarios WHERE id = ?', [usuarioId]);
    const u = filas[0];
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });

    const cambios = [];
    const valores = [];

    if (nombre !== undefined) {
      if (!String(nombre).trim()) return res.status(400).json({ error: 'El nombre no puede estar vacío' });
      cambios.push('nombre = ?'); valores.push(String(nombre).trim());
    }
    if (correo !== undefined) {
      const c = String(correo).trim().toLowerCase();
      if (!correoValido(c)) return res.status(400).json({ error: 'El correo no tiene un formato válido' });
      const [dup] = await pool.query('SELECT id FROM usuarios WHERE LOWER(correo) = ? AND id <> ?', [c, usuarioId]);
      if (dup[0]) return res.status(409).json({ error: 'Ya existe una cuenta con ese correo' });
      cambios.push('correo = ?'); valores.push(c);
    }
    if (contrasenaNueva !== undefined && contrasenaNueva !== '') {
      if (String(contrasenaNueva).length < MIN_CONTRASENA) {
        return res.status(400).json({ error: `La contraseña debe tener al menos ${MIN_CONTRASENA} caracteres` });
      }
      if (!contrasenaActual || !(await bcrypt.compare(String(contrasenaActual), u.contrasena_hash))) {
        return res.status(401).json({ error: 'La contraseña actual es incorrecta' });
      }
      cambios.push('contrasena_hash = ?'); valores.push(await bcrypt.hash(String(contrasenaNueva), 10));
    }

    if (nombreNegocio !== undefined || giro !== undefined) {
      const sets = []; const vals = [];
      if (nombreNegocio !== undefined) {
        if (!String(nombreNegocio).trim()) return res.status(400).json({ error: 'El nombre del negocio no puede estar vacío' });
        sets.push('nombre = ?'); vals.push(String(nombreNegocio).trim());
      }
      if (giro !== undefined) {
        if (!GIROS.includes(giro)) return res.status(400).json({ error: 'Selecciona un giro válido' });
        sets.push('giro = ?'); vals.push(giro);
      }
      await pool.query(`UPDATE negocios SET ${sets.join(', ')} WHERE id = ?`, [...vals, negocioId]);
    }

    if (cambios.length) {
      await pool.query(`UPDATE usuarios SET ${cambios.join(', ')} WHERE id = ?`, [...valores, usuarioId]);
    }

    res.json({ mensaje: 'Perfil actualizado', ...(await perfilDe(usuarioId)) });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Ya existe una cuenta con ese correo' });
    console.error('Error en PUT /me:', e.message);
    res.status(500).json({ error: 'No se pudo actualizar el perfil' });
  }
});

// ---- Recuperación de acceso por código enviado al correo (tabla recuperacion_codigos) ----
const VIGENCIA_MIN = 10;
const VIGENCIA_RESET_MIN = 15;
const MAX_INTENTOS = 5;
const ESPERA_REENVIO_SEG = 60;
const sha256 = (t) => crypto.createHash('sha256').update(t).digest('hex');
const huella = (hash) => sha256(hash).slice(0, 16); // invalida el token de restablecer al cambiar la contraseña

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

// Verifica el código de 6 dígitos y entrega un token de un solo propósito para DEFINIR una nueva contraseña
// (ya no se inicia sesión directamente con el código).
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

    const tokenRestablecer = jwt.sign(
      { usuarioId: u.id, proposito: 'restablecer', h: huella(u.contrasena_hash) },
      process.env.JWT_SECRET,
      { expiresIn: `${VIGENCIA_RESET_MIN}m` }
    );
    res.json({ tokenRestablecer, nombre: u.nombre, venceEnMin: VIGENCIA_RESET_MIN });
  } catch (e) {
    console.error('Error en /recuperar/verificar:', e.message);
    res.status(503).json({ error: 'No podemos verificar el código en este momento, intenta en unos minutos' });
  }
});

router.post('/recuperar/restablecer', async (req, res) => {
  const { tokenRestablecer } = req.body;
  const contrasenaNueva = String(req.body.contrasenaNueva || '');
  if (contrasenaNueva.length < MIN_CONTRASENA) {
    return res.status(400).json({ error: `La contraseña debe tener al menos ${MIN_CONTRASENA} caracteres` });
  }

  let datos;
  try {
    datos = jwt.verify(String(tokenRestablecer || ''), process.env.JWT_SECRET);
    if (datos.proposito !== 'restablecer') throw new Error('token');
  } catch (_) {
    return res.status(401).json({ error: 'El permiso para cambiar la contraseña venció. Solicita un código nuevo.' });
  }

  try {
    const [filas] = await pool.query('SELECT * FROM usuarios WHERE id = ?', [datos.usuarioId]);
    const u = filas[0];
    if (!u || huella(u.contrasena_hash) !== datos.h) {
      return res.status(401).json({ error: 'El permiso para cambiar la contraseña ya no es válido. Solicita un código nuevo.' });
    }
    const hash = await bcrypt.hash(contrasenaNueva, 10);
    await pool.query('UPDATE usuarios SET contrasena_hash = ? WHERE id = ?', [hash, u.id]);
    const perfil = await perfilDe(u.id);
    res.json({ mensaje: 'Contraseña actualizada', token: firmarSesion(u), ...perfil });
  } catch (e) {
    console.error('Error en /recuperar/restablecer:', e.message);
    res.status(503).json({ error: 'No pudimos cambiar la contraseña, intenta en unos minutos' });
  }
});

module.exports = router;
