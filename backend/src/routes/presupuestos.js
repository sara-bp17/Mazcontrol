const router = require('express').Router();
const { randomUUID } = require('crypto');
const pool = require('../config/tidb');
const auth = require('../middleware/auth');
const { validarCategoria, REGEX_MES } = require('../services/validaciones');
const { resumenPresupuesto } = require('../services/presupuesto');

const mesActual = () => new Date().toISOString().slice(0, 7);

// GET /api/presupuestos[?mes=AAAA-MM] -> presupuesto general y por categoría del mes, con lo gastado y el porcentaje usado
router.get('/', auth, async (req, res) => {
  const mes = req.query.mes || mesActual();
  if (!REGEX_MES.test(mes)) return res.status(400).json({ error: 'El mes debe tener formato AAAA-MM' });
  try {
    res.json(await resumenPresupuesto(req.usuario.negocioId, mes));
  } catch (e) {
    console.error('Error al consultar presupuestos:', e.message);
    res.status(500).json({ error: 'No se pudo obtener el presupuesto' });
  }
});

// PUT /api/presupuestos -> fija el presupuesto del mes. Sin categoriaId es el presupuesto general del negocio.
// body: { monto, mes?, categoriaId? }
router.put('/', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  const mes = req.body.mes || mesActual();
  const categoriaId = req.body.categoriaId || null;
  const monto = Number(req.body.monto);

  if (!REGEX_MES.test(mes)) return res.status(400).json({ error: 'El mes debe tener formato AAAA-MM' });
  if (!Number.isFinite(monto) || monto < 0) return res.status(400).json({ error: 'El monto debe ser un número mayor o igual a 0' });

  try {
    const errCat = await validarCategoria(categoriaId, negocioId, 'gasto');
    if (errCat) return res.status(400).json({ error: errCat });

    const [existente] = await pool.query(
      `SELECT id FROM presupuestos WHERE negocio_id = ? AND mes = ? AND ${categoriaId ? 'categoria_id = ?' : 'categoria_id IS NULL'} LIMIT 1`,
      categoriaId ? [negocioId, mes, categoriaId] : [negocioId, mes]
    );
    if (existente[0]) {
      await pool.query('UPDATE presupuestos SET monto = ? WHERE id = ?', [monto, existente[0].id]);
    } else {
      await pool.query(
        'INSERT INTO presupuestos (id, negocio_id, categoria_id, mes, monto) VALUES (?, ?, ?, ?, ?)',
        [randomUUID(), negocioId, categoriaId, mes, monto]
      );
    }
    res.json(await resumenPresupuesto(negocioId, mes));
  } catch (e) {
    console.error('Error al guardar presupuesto:', e.message);
    res.status(500).json({ error: 'No se pudo guardar el presupuesto' });
  }
});

module.exports = router;
