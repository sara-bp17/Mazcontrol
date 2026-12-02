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

// POST /api/ingresos/venta -> Registra venta de mercancía y actualiza stock
router.post('/venta', auth, async (req, res) => {
  const { monto, fecha, categoriaId = null, concepto = 'Venta de mercancía', items } = req.body;
  const negocioId = req.usuario.negocioId;

  if (!monto || monto <= 0 || !fecha || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Monto, fecha e items son obligatorios' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const ingresoId = randomUUID();
    await conn.query(
      'INSERT INTO ingresos (id, negocio_id, categoria_id, monto, fecha, concepto) VALUES (?, ?, ?, ?, ?, ?)',
      [ingresoId, negocioId, categoriaId, monto, fecha, concepto]
    );

    for (const item of items) {
      if (!item.productoId || !item.cantidad || item.cantidad <= 0) {
        await conn.rollback();
        return res.status(400).json({ error: 'Cantidad o producto inválido' });
      }

      // Verificar stock con bloqueo de fila
      const [filas] = await conn.query(
        'SELECT stock_actual FROM productos WHERE id = ? AND negocio_id = ? AND activo = TRUE FOR UPDATE',
        [item.productoId, negocioId]
      );

      if (filas.length === 0) {
        await conn.rollback();
        return res.status(404).json({ error: 'Producto no encontrado' });
      }

      if (Number(filas[0].stock_actual) < Number(item.cantidad)) {
        await conn.rollback();
        return res.status(400).json({ error: 'Stock insuficiente' });
      }

      // Restar stock
      await conn.query(
        'UPDATE productos SET stock_actual = stock_actual - ? WHERE id = ? AND negocio_id = ?',
        [item.cantidad, item.productoId, negocioId]
      );

      // Registrar movimiento de salida
      await conn.query(
        `INSERT INTO movimientos_inventario 
         (id, negocio_id, producto_id, tipo, cantidad, fecha, ingreso_id) 
         VALUES (?, ?, ?, 'salida', ?, ?, ?)`,
        [randomUUID(), negocioId, item.productoId, item.cantidad, fecha, ingresoId]
      );
    }

    await conn.commit();
    res.status(201).json({ id: ingresoId, mensaje: 'Venta registrada y stock actualizado' });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ error: 'La transacción no se completó. No se registró ningún cambio.' });
  } finally {
    conn.release();
  }
});

module.exports = router;