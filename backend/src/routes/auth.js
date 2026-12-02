<<<<<<< HEAD
=======
// const router = require('express').Router();
// const bcrypt = require('bcrypt');
// const jwt = require('jsonwebtoken');
// const { randomUUID } = require('crypto');
// const pool = require('../config/tidb');
// router.post('/registro', async (req, res) => {
//   const { nombre, correo, contrasena, nombreNegocio, giro } = req.body;
//   if (!nombre || !correo || !contrasena || !nombreNegocio || !giro) {
//     return res.status(400).json({ error: 'Faltan datos' });
//   }
//   const conn = await pool.getConnection();
//   try {
//     await conn.beginTransaction();
//     const negocioId = randomUUID();
//     const usuarioId = randomUUID();
//     const hash = await bcrypt.hash(contrasena, 10);
//     await conn.query('INSERT INTO negocios (id, nombre, giro) VALUES (?,?,?)',[negocioId, nombreNegocio, giro]);
//     await conn.query(
//       'INSERT INTO usuarios (id, negocio_id, nombre, correo, contrasena_hash) VALUES (?,?,?,?,?)',  [usuarioId, negocioId, nombre, correo, hash]);
//     await conn.commit();
//     res.status(201).json({ mensaje: 'Cuenta creada', negocioId });
//   } catch (e) {
//     await conn.rollback();
//     res.status(500).json({ error: 'No se pudo crear la cuenta' });
//   } finally {
//     conn.release();
//     }
// });
// router.post('/login', async (req, res) => {
// const { correo, contrasena } = req.body;
// try {
// const [filas] = await pool.query('SELECT * FROM usuarios WHERE correo = ?', [correo]);const u = filas[0];
// if (!u || !(await bcrypt.compare(contrasena, u.contrasena_hash))) {
// return res.status(401).json({ error: 'Correo o contraseña incorrectos' 
// });
// }
// const token = jwt.sign({ usuarioId: u.id, negocioId: u.negocio_id },
// process.env.JWT_SECRET, { expiresIn: '8h' });
// res.json({ token, nombre: u.nombre });
// } catch (e) {
// res.status(503).json({ error: 'No podemos iniciar sesión en este momento, intenta en unos minutos' });
// }
// });
// module.exports = router;

// const router = require('express').Router();
// const bcrypt = require('bcrypt');
// const jwt = require('jsonwebtoken');
// const { randomUUID } = require('crypto');
// const pool = require('../config/tidb');

// router.post('/registro', async (req, res) => {
//   const { nombre, correo, contrasena, nombreNegocio, giro } = req.body;
//   if (!nombre || !correo || !contrasena || !nombreNegocio || !giro) {
//     return res.status(400).json({ error: 'Faltan datos' });
//   }

//   let conn;
//   try {
//     conn = await pool.getConnection();
//     await conn.beginTransaction();

//     const negocioId = randomUUID();
//     const usuarioId = randomUUID();
//     const hash = await bcrypt.hash(contrasena, 10);

//     await conn.query(
//       'INSERT INTO negocios (id, nombre, giro) VALUES (?,?,?)',
//       [negocioId, nombreNegocio, giro]
//     );
//     await conn.query(
//       'INSERT INTO usuarios (id, negocio_id, nombre, correo, contrasena_hash) VALUES (?,?,?,?,?)',
//       [usuarioId, negocioId, nombre, correo, hash]
//     );

//     await conn.commit();
//     res.status(201).json({ mensaje: 'Cuenta creada', negocioId });
//   } catch (e) {
//     if (conn) await conn.rollback();
//     console.error('Error en /registro:', e.message);
//     res.status(500).json({ error: 'No se pudo crear la cuenta' });
//   } finally {
//     if (conn) conn.release();
//   }
// });

// router.post('/login', async (req, res) => {
//   const { correo, contrasena } = req.body;
//   try {
//     const [filas] = await pool.query('SELECT * FROM usuarios WHERE correo = ?', [correo]);
//     const u = filas[0];
//     if (!u || !(await bcrypt.compare(contrasena, u.contrasena_hash))) {
//       return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
//     }
//     const token = jwt.sign(
//       { usuarioId: u.id, negocioId: u.negocio_id },
//       process.env.JWT_SECRET,
//       { expiresIn: '8h' }
//     );
//     res.json({ token, nombre: u.nombre });
//   } catch (e) {
//     console.error('Error en /login:', e.message);
//     res.status(503).json({ error: 'No podemos iniciar sesión en este momento, intenta en unos minutos' });
//   }
// });

// module.exports = router;

// const router = require('express').Router();
// const bcrypt = require('bcrypt');
// const jwt = require('jsonwebtoken');
// const { randomUUID } = require('crypto');
// const pool = require('../config/tidb');

// router.post('/registro', async (req, res) => {
//   const { nombre, correo, contrasena, nombreNegocio, giro } = req.body;
//   if (!nombre || !correo || !contrasena || !nombreNegocio || !giro) {
//     return res.status(400).json({ error: 'Faltan datos' });
//   }

//   let conn;
//   try {
//     conn = await pool.getConnection();
//     await conn.beginTransaction();

//     const negocioId = randomUUID();
//     const usuarioId = randomUUID();
//     const hash = await bcrypt.hash(contrasena, 10);

//     await conn.query(
//       'INSERT INTO negocios (id, nombre, giro) VALUES (?,?,?)',
//       [negocioId, nombreNegocio, giro]
//     );
//     await conn.query(
//       'INSERT INTO usuarios (id, negocio_id, nombre, correo, contrasena_hash) VALUES (?,?,?,?,?)',
//       [usuarioId, negocioId, nombre, correo, hash]
//     );

//     // Lo nuevo de la Etapa 7: categorías iniciales del negocio
//     const categoriasBase = [
//       ['Insumos', 'gasto'],
//       ['Servicios', 'gasto'],
//       ['Renta', 'gasto'],
//       ['Sueldos', 'gasto'],
//       ['Ventas', 'ingreso']
//     ];

//     for (const [nombreCat, tipoCat] of categoriasBase) {
//       await conn.query(
//         'INSERT INTO categorias (id, negocio_id, nombre, tipo) VALUES (?, ?, ?, ?)',
//         [randomUUID(), negocioId, nombreCat, tipoCat]
//       );
//     }

//     await conn.commit();
//     res.status(201).json({ mensaje: 'Cuenta creada', negocioId });
//   } catch (e) {
//     if (conn) await conn.rollback();
//     console.error('Error en /registro:', e.message);
//     res.status(500).json({ error: 'No se pudo crear la cuenta' });
//   } finally {
//     if (conn) conn.release();
//   }
// });

// router.post('/login', async (req, res) => {
//   const { correo, contrasena } = req.body;
//   try {
//     const [filas] = await pool.query('SELECT * FROM usuarios WHERE correo = ?', [correo]);
//     const u = filas[0];
//     if (!u || !(await bcrypt.compare(contrasena, u.contrasena_hash))) {
//       return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
//     }
//     const token = jwt.sign(
//       { usuarioId: u.id, negocioId: u.negocio_id },
//       process.env.JWT_SECRET,
//       { expiresIn: '8h' }
//     );
//     res.json({ token, nombre: u.nombre });
//   } catch (e) {
//     console.error('Error en /login:', e.message);
//     res.status(503).json({ error: 'No podemos iniciar sesión en este momento, intenta en unos minutos' });
//   }
// });

// module.exports = router;

>>>>>>> main
const router = require('express').Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('crypto');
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
    { nombre: 'Ventas', tipo: 'ingreso' }
  ],
  productos: []
};

router.post('/registro', async (req, res) => {
  const { nombre, correo, contrasena, nombreNegocio, giro } = req.body;
  if (!nombre || !correo || !contrasena || !nombreNegocio || !giro) {
    return res.status(400).json({ error: 'Faltan datos' });
  }

<<<<<<< HEAD
=======
  // 1. Buscar plantilla en MongoDB (con respaldo si Mongo no responde)
>>>>>>> main
  let plantilla = null;
  try {
    if (mongoose.connection.readyState === 1) {
      plantilla = await PlantillaGiro.findOne({ giro }).maxTimeMS(3000)
        || await PlantillaGiro.findOne({ giro: 'Otro' }).maxTimeMS(3000);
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

<<<<<<< HEAD
=======
    // Crear categorías de la plantilla en TiDB
>>>>>>> main
    for (const cat of datosPlantilla.categorias) {
      await conn.query(
        'INSERT INTO categorias (id, negocio_id, nombre, tipo) VALUES (?, ?, ?, ?)',
        [randomUUID(), negocioId, cat.nombre, cat.tipo]
      );
    }

<<<<<<< HEAD
=======
    // Crear productos iniciales de la plantilla en TiDB y sus campos extra en MongoDB
>>>>>>> main
    const extrasParaMongo = [];
    for (const prod of datosPlantilla.productos) {
      const productoId = randomUUID();
      await conn.query(
        'INSERT INTO productos (id, negocio_id, nombre, unidad, precio_compra, precio_venta, stock_actual, stock_minimo) VALUES (?, ?, ?, ?, 0, 0, 0, 0)',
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

module.exports = router;