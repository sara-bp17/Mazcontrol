const router = require('express').Router();
const { randomUUID } = require('crypto');
const pool = require('../config/tidb');
const auth = require('../middleware/auth');
const { guardarDetalle, limpiarTicket } = require('../services/detalles');
const { validarCategoria, fechaValida } = require('../services/validaciones');

// POST /api/gastos -> Registra un gasto general en TiDB y su detalle (observaciones/ticket) en MongoDB
router.post('/', auth, async (req, res) => {
  const { categoriaId, monto, fecha, concepto, observaciones, ticket } = req.body;

  if (!monto || !(Number(monto) > 0) || !fecha) {
    return res.status(400).json({ error: 'Monto mayor a 0 y fecha son obligatorios' });
  }
  if (!fechaValida(fecha)) return res.status(400).json({ error: 'La fecha debe tener formato AAAA-MM-DD' });

  try {
    const errCat = await validarCategoria(categoriaId, req.usuario.negocioId, 'gasto');
    if (errCat) return res.status(400).json({ error: errCat });

    const id = randomUUID();

    // 1. Primero se guarda en TiDB (base crítica)
    await pool.query(
      'INSERT INTO gastos (id, negocio_id, categoria_id, monto, fecha, concepto) VALUES (?, ?, ?, ?, ?, ?)',
      [id, req.usuario.negocioId, categoriaId || null, monto, fecha, concepto || null]
    );

    // 2. Después se intenta guardar el detalle flexible en MongoDB (si falla queda pendiente y se reintenta solo)
    const detalleGuardado = await guardarDetalle({
      tipo: 'gasto',
      movimientoId: id,
      negocioId: req.usuario.negocioId,
      observaciones: observaciones || concepto || '',
      ticket: limpiarTicket(ticket),
    });

    res.status(201).json({ id, mensaje: 'Gasto registrado', detallesPendientes: !detalleGuardado });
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
      SELECT g.id, g.monto, g.fecha, g.concepto, g.categoria_id, c.nombre AS categoria, g.detalles_pendientes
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

// POST /api/gastos/compra -> Registra compra de mercancía (varios productos), actualiza stock y guarda el detalle en MongoDB
router.post('/compra', auth, async (req, res) => {
  const { monto, fecha, categoriaId = null, concepto = 'Compra de mercancía', items, observaciones, ticket } = req.body;
  const negocioId = req.usuario.negocioId;

  if (!monto || !(Number(monto) > 0) || !fecha || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Monto, fecha e items son obligatorios' });
  }
  if (!fechaValida(fecha)) return res.status(400).json({ error: 'La fecha debe tener formato AAAA-MM-DD' });

  let conn;
  try {
    const errCat = await validarCategoria(categoriaId, negocioId, 'gasto');
    if (errCat) return res.status(400).json({ error: errCat });

    conn = await pool.getConnection();
    await conn.beginTransaction();

    const gastoId = randomUUID();
    await conn.query(
      'INSERT INTO gastos (id, negocio_id, categoria_id, monto, fecha, concepto) VALUES (?, ?, ?, ?, ?, ?)',
      [gastoId, negocioId, categoriaId, monto, fecha, concepto]
    );

    for (const item of items) {
      if (!item.productoId || !(Number(item.cantidad) > 0)) {
        const err = new Error('Item inválido');
        err.http = 400;
        throw err;
      }

      const [upd] = await conn.query(
        'UPDATE productos SET stock_actual = stock_actual + ? WHERE id = ? AND negocio_id = ? AND activo = TRUE',
        [item.cantidad, item.productoId, negocioId]
      );

      if (upd.affectedRows === 0) {
        const err = new Error('Producto no encontrado');
        err.http = 404;
        throw err;
      }

      await conn.query(
        `INSERT INTO movimientos_inventario
         (id, negocio_id, producto_id, tipo, cantidad, fecha, gasto_id, motivo)
         VALUES (?, ?, ?, 'entrada', ?, ?, ?, 'compra')`,
        [randomUUID(), negocioId, item.productoId, item.cantidad, fecha, gastoId]
      );
    }

    await conn.commit();

    const detalleGuardado = await guardarDetalle({
      tipo: 'gasto',
      movimientoId: gastoId,
      negocioId,
      observaciones: observaciones || concepto || '',
      ticket: limpiarTicket(ticket),
    });

    res.status(201).json({
      id: gastoId,
      mensaje: 'Compra registrada y stock actualizado',
      detallesPendientes: !detalleGuardado,
    });
  } catch (e) {
    if (conn) await conn.rollback();
    console.error('Error en compra:', e.message);
    if (e.http) {
      return res.status(e.http).json({ error: `${e.message}. No se registró ningún cambio.` });
    }
    res.status(500).json({ error: 'La transacción no se completó. No se registró ningún cambio.' });
  } finally {
    if (conn) conn.release();
  }
});

module.exports = router;
