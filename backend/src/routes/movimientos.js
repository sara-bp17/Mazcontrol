const router = require('express').Router();
const pool = require('../config/tidb');
const auth = require('../middleware/auth');

// GET /api/movimientos -> Historial combinado de ingresos y gastos
router.get('/', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;

  try {
    const [filas] = await pool.query(
      `
      (SELECT id, 'gasto' AS tipo, monto, fecha, concepto, creado_en
       FROM gastos
       WHERE negocio_id = ?)
      UNION ALL
      (SELECT id, 'ingreso' AS tipo, monto, fecha, concepto, creado_en
       FROM ingresos
       WHERE negocio_id = ?)
      ORDER BY fecha DESC, creado_en DESC
      `,
      [negocioId, negocioId]
    );
    res.json(filas);
  } catch (e) {
    console.error('Error al obtener movimientos:', e.message);
    res.status(500).json({ error: 'No se pudo cargar el historial de movimientos' });
  }
});

module.exports = router;