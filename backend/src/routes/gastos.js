const router = require('express').Router();
const { randomUUID } = require('crypto');
const pool = require('../config/tidb');
const auth = require('../middleware/auth');

// POST /api/gastos -> Registra un gasto
router.post('/', auth, async (req, res) => {
  const { categoriaId, monto, fecha, concepto } = req.body;

  if (!monto || Number(monto) <= 0 || !fecha) {
    return res.status(400).json({ error: 'Monto mayor a 0 y fecha son obligatorios' });
  }

  try {
    const id = randomUUID();
    await pool.query(
      'INSERT INTO gastos (id, negocio_id, categoria_id, monto, fecha, concepto) VALUES (?, ?, ?, ?, ?, ?)',
      [id, req.usuario.negocioId, categoriaId || null, monto, fecha, concepto || null]
    );
    res.status(201).json({ id, mensaje: 'Gasto registrado' });
  } catch (e) {
    console.error('Error al registrar gasto:', e.message);
    res.status(500).json({ error: 'No se pudo registrar el gasto' });
  }
});

// GET /api/gastos -> Lista gastos (opcional: ?mes=AAAA-MM)
router.get('/', auth, async (req, res) => {
  const { mes } = req.query;

  try {
    let sql = `
      SELECT g.id, g.monto, g.fecha, g.concepto, g.categoria_id, c.nombre AS categoria
      FROM gastos g
      LEFT JOIN categorias c ON c.id = g.categoria_id
      WHERE g.negocio_id = ?
    `;
    const params = [req.usuario.negocioId];

    if (mes) {
      sql += " AND DATE_FORMAT(g.fecha, '%Y-%m') = ?";
      params.push(mes);
    }

    sql += ' ORDER BY g.fecha DESC, g.creado_en DESC';

    const [filas] = await pool.query(sql, params);
    res.json(filas);
  } catch (e) {
    console.error('Error al listar gastos:', e.message);
    res.status(500).json({ error: 'No se pudieron obtener los gastos' });
  }
});

module.exports = router;