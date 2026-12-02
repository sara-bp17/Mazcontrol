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


router.post('/compra', auth, async (req, res) => {
  const { monto, fecha, categoriaId = null, concepto = 'Compra de mercancía', items } = req.body;
  const negocioId = req.usuario.negocioId;

  if (!monto || Number(monto) <= 0 || !fecha || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Monto, fecha e items son obligatorios' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const gastoId = randomUUID();
    await conn.query(
      'INSERT INTO gastos (id, negocio_id, categoria_id, monto, fecha, concepto) VALUES (?, ?, ?, ?, ?, ?)',
      [gastoId, negocioId, categoriaId, monto, fecha, concepto]
    );

    for (const item of items) {
      if (!item.productoId || !item.cantidad || Number(item.cantidad) <= 0) {
        throw new Error('Item inválido');
      }

      const [upd] = await conn.query(
        'UPDATE productos SET stock_actual = stock_actual + ? WHERE id = ? AND negocio_id = ? AND activo = TRUE',
        [item.cantidad, item.productoId, negocioId]
      );

      if (upd.affectedRows === 0) {
        throw new Error('Producto no encontrado');
      }

      await conn.query(
        `INSERT INTO movimientos_inventario 
         (id, negocio_id, producto_id, tipo, cantidad, fecha, gasto_id) 
         VALUES (?, ?, ?, 'entrada', ?, ?, ?)`,
        [randomUUID(), negocioId, item.productoId, item.cantidad, fecha, gastoId]
      );
    }

    await conn.commit();
    res.status(201).json({ id: gastoId, mensaje: 'Compra registrada y stock actualizado' });
  } catch (e) {
    await conn.rollback();
    console.error('Error en compra:', e.message);
    res.status(500).json({ error: 'La transacción no se completó. No se registró ningún cambio.' });
  } finally {
    conn.release();
  }
});

module.exports = router;