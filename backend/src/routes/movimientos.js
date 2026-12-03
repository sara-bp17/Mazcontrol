const router = require('express').Router();
const crypto = require('crypto');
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

// POST /api/movimientos -> Registrar ingreso o gasto
router.post('/', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  const {
    tipo,
    categoria_id,
    categoriaId,
    monto,
    fecha,
    concepto,
    detalles_pendientes,
    detallesPendientes
  } = req.body;

  const tipoNormalizado = tipo ? String(tipo).toLowerCase().trim() : 'ingreso';
  const montoNum = Number(monto);

  if (!['ingreso', 'gasto'].includes(tipoNormalizado)) {
    return res.status(400).json({ error: 'El tipo debe ser "ingreso" o "gasto"' });
  }
  if (!Number.isFinite(montoNum) || montoNum <= 0) {
    return res.status(400).json({ error: 'El monto debe ser mayor a 0' });
  }

  const id = crypto.randomUUID();
  const fechaFinal = fecha || new Date().toISOString().slice(0, 10);
  const conceptoFinal = (concepto || '').trim() || 'Movimiento';

  try {
    if (tipoNormalizado === 'ingreso') {
      const categoriaFinal = categoria_id ?? categoriaId ?? null;
      const detallesFinal = detalles_pendientes ?? detallesPendientes ?? 0;

      await pool.query(
        `INSERT INTO ingresos (id, negocio_id, categoria_id, monto, fecha, concepto, detalles_pendientes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, negocioId, categoriaFinal, montoNum, fechaFinal, conceptoFinal, detallesFinal]
      );

      return res.status(201).json({
        id,
        tipo: 'ingreso',
        negocio_id: negocioId,
        categoria_id: categoriaFinal,
        monto: montoNum,
        fecha: fechaFinal,
        concepto: conceptoFinal,
        detalles_pendientes: detallesFinal
      });
    }

    const categoriaGasto = categoria_id ?? categoriaId ?? null;
    await pool.query(
      `INSERT INTO gastos (id, negocio_id, categoria_id, monto, fecha, concepto)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, negocioId, categoriaGasto, montoNum, fechaFinal, conceptoFinal]
    );

    return res.status(201).json({
      id,
      tipo: 'gasto',
      negocio_id: negocioId,
      categoria_id: categoriaGasto,
      monto: montoNum,
      fecha: fechaFinal,
      concepto: conceptoFinal
    });
  } catch (e) {
    console.error('Error al crear movimiento:', e.message);
    res.status(500).json({ error: `No se pudo guardar el movimiento: ${e.message}` });
  }
});

module.exports = router;