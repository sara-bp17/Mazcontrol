const router = require('express').Router();
const pool = require('../config/tidb');
const auth = require('../middleware/auth');
const DetalleMovimiento = require('../models/DetalleMovimiento');
const ProductoExtra = require('../models/ProductoExtra');
const { mongoDisponible, conTimeout } = require('../services/mongoSeguro');

// Tablas con negocio_id (nunca se exportan hashes de contraseña ni datos de otros negocios)
const TABLAS = ['categorias', 'productos', 'gastos', 'ingresos', 'movimientos_inventario', 'presupuestos'];

// GET /api/respaldo/exportar -> descarga un archivo JSON con TODOS los datos del negocio del usuario autenticado
router.get('/exportar', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  try {
    const [[negocio]] = await pool.query('SELECT id, nombre, giro, creado_en FROM negocios WHERE id = ?', [negocioId]);
    if (!negocio) return res.status(404).json({ error: 'Negocio no encontrado' });

    const datos = {};
    for (const tabla of TABLAS) {
      const [filas] = await pool.query(`SELECT * FROM \`${tabla}\` WHERE negocio_id = ?`, [negocioId]);
      datos[tabla] = filas;
    }

    // Detalles complementarios (MongoDB): si está caído, el respaldo sale igual pero lo indica
    const complementario = { disponible: false, detalleMovimientos: [], productoExtras: [] };
    if (mongoDisponible()) {
      try {
        const [detalles, extras] = await Promise.all([
          conTimeout(DetalleMovimiento.find({ negocioId }).select('-__v').lean().maxTimeMS(3000)),
          conTimeout(ProductoExtra.find({ negocioId }).select('-__v').lean().maxTimeMS(3000)),
        ]);
        complementario.disponible = true;
        complementario.detalleMovimientos = detalles;
        complementario.productoExtras = extras;
      } catch (e) { /* se deja disponible:false */ }
    }

    const hoy = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="mazcontrol_respaldo_${hoy}.json"`);
    res.send(JSON.stringify({
      aplicacion: 'Mazcontrol',
      version: 1,
      generadoEn: new Date().toISOString(),
      negocio,
      datos,
      complementario,
    }, null, 2));
  } catch (e) {
    console.error('Error al exportar respaldo:', e.message);
    res.status(503).json({ error: 'No se pudo generar el respaldo en este momento. Intenta de nuevo.' });
  }
});

module.exports = router;
