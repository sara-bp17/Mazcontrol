const router = require('express').Router();
const { randomUUID } = require('crypto');
const pool = require('../config/tidb');
const auth = require('../middleware/auth');

// POST /api/ingresos -> Registra un ingreso
router.post('/', auth, async (req, res) => {
  const { categoriaId, monto, fecha, concepto } = req.body;

  if (!monto || Number(monto) <= 0 || !fecha) {
    return res.status(400).json({ error: 'Monto mayor a 0 y fecha son obligatorios' });
  }

  try {
    const id = randomUUID();
    await pool.query(
      'INSERT INTO ingresos (id, negocio_id, categoria_id, monto, fecha, concepto) VALUES (?, ?, ?, ?, ?, ?)',
      [id, req.usuario.negocioId, categoriaId || null, monto, fecha, concepto || null]
    );
    res.status(201).json({ id, mensaje: 'Ingreso registrado' });
  } catch (e) {
    console.error('Error al registrar ingreso:', e.message);
    res.status(500).json({ error: 'No se pudo registrar el ingreso' });
  }
});

// GET /api/ingresos -> Lista ingresos (opcional: ?mes=AAAA-MM)
router.get('/', auth, async (req, res) => {
  const { mes } = req.query;

  try {
    let sql = `
      SELECT i.id, i.monto, i.fecha, i.concepto, i.categoria_id, c.nombre AS categoria
      FROM ingresos i
      LEFT JOIN categorias c ON c.id = i.categoria_id
      WHERE i.negocio_id = ?
    `;
    const params = [req.usuario.negocioId];

    if (mes) {
      sql += " AND DATE_FORMAT(i.fecha, '%Y-%m') = ?";
      params.push(mes);
    }

    sql += ' ORDER BY i.fecha DESC, i.creado_en DESC';

    const [filas] = await pool.query(sql, params);
    res.json(filas);
  } catch (e) {
    console.error('Error al listar ingresos:', e.message);
    res.status(500).json({ error: 'No se pudieron obtener los ingresos' });
  }
});

module.exports = router;