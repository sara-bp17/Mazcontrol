const router = require('express').Router();
const { randomUUID } = require('crypto');
const pool = require('../config/tidb');
const auth = require('../middleware/auth');
const { guardarDetalle, limpiarTicket } = require('../services/detalles');
const { validarCategoria, fechaValida } = require('../services/validaciones');

// POST /api/ingresos -> Registra un ingreso (otro ingreso / servicio) y su detalle en MongoDB
router.post('/', auth, async (req, res) => {
  const { categoriaId, monto, fecha, concepto, observaciones, ticket } = req.body;

  if (!monto || !(Number(monto) > 0) || !fecha) {
    return res.status(400).json({ error: 'Monto mayor a 0 y fecha son obligatorios' });
  }
  if (!fechaValida(fecha)) return res.status(400).json({ error: 'La fecha debe tener formato AAAA-MM-DD' });

  try {
    const errCat = await validarCategoria(categoriaId, req.usuario.negocioId, 'ingreso');
    if (errCat) return res.status(400).json({ error: errCat });

    const id = randomUUID();
    await pool.query(
      'INSERT INTO ingresos (id, negocio_id, categoria_id, monto, fecha, concepto) VALUES (?, ?, ?, ?, ?, ?)',
      [id, req.usuario.negocioId, categoriaId || null, monto, fecha, concepto || null]
    );

    const detalleGuardado = await guardarDetalle({
      tipo: 'ingreso',
      movimientoId: id,
      negocioId: req.usuario.negocioId,
      observaciones: observaciones || concepto || '',
      ticket: limpiarTicket(ticket),
    });

    res.status(201).json({ id, mensaje: 'Ingreso registrado', detallesPendientes: !detalleGuardado });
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
      SELECT i.id, i.monto, i.fecha, i.concepto, i.categoria_id, c.nombre AS categoria, i.detalles_pendientes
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

// POST /api/ingresos/venta -> Registra venta de mercancía (varios productos) y descuenta stock
router.post('/venta', auth, async (req, res) => {
  const { monto, fecha, categoriaId = null, concepto = 'Venta de mercancía', items, observaciones, ticket } = req.body;
  const negocioId = req.usuario.negocioId;

  if (!monto || !(Number(monto) > 0) || !fecha || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Monto, fecha e items son obligatorios' });
  }
  if (!fechaValida(fecha)) return res.status(400).json({ error: 'La fecha debe tener formato AAAA-MM-DD' });

  let conn;
  try {
    const errCat = await validarCategoria(categoriaId, negocioId, 'ingreso');
    if (errCat) return res.status(400).json({ error: errCat });

    conn = await pool.getConnection();
    await conn.beginTransaction();

    const ingresoId = randomUUID();
    await conn.query(
      'INSERT INTO ingresos (id, negocio_id, categoria_id, monto, fecha, concepto) VALUES (?, ?, ?, ?, ?, ?)',
      [ingresoId, negocioId, categoriaId, monto, fecha, concepto]
    );

    for (const item of items) {
      if (!item.productoId || !(Number(item.cantidad) > 0)) {
        const err = new Error('Cantidad o producto inválido');
        err.http = 400;
        throw err;
      }

      // Verificar stock con bloqueo de fila
      const [filas] = await conn.query(
        'SELECT stock_actual FROM productos WHERE id = ? AND negocio_id = ? AND activo = TRUE FOR UPDATE',
        [item.productoId, negocioId]
      );

      if (filas.length === 0) {
        const err = new Error('Producto no encontrado');
        err.http = 404;
        throw err;
      }

      if (Number(filas[0].stock_actual) < Number(item.cantidad)) {
        const err = new Error('Stock insuficiente');
        err.http = 400;
        throw err;
      }

      await conn.query(
        'UPDATE productos SET stock_actual = stock_actual - ? WHERE id = ? AND negocio_id = ?',
        [item.cantidad, item.productoId, negocioId]
      );

      await conn.query(
        `INSERT INTO movimientos_inventario
         (id, negocio_id, producto_id, tipo, cantidad, fecha, ingreso_id, motivo)
         VALUES (?, ?, ?, 'salida', ?, ?, ?, 'venta')`,
        [randomUUID(), negocioId, item.productoId, item.cantidad, fecha, ingresoId]
      );
    }

    await conn.commit();

    const detalleGuardado = await guardarDetalle({
      tipo: 'ingreso',
      movimientoId: ingresoId,
      negocioId,
      observaciones: observaciones || concepto || '',
      ticket: limpiarTicket(ticket),
    });

    res.status(201).json({
      id: ingresoId,
      mensaje: 'Venta registrada y stock actualizado',
      detallesPendientes: !detalleGuardado,
    });
  } catch (e) {
    if (conn) await conn.rollback();
    console.error('Error en venta:', e.message);
    if (e.http) return res.status(e.http).json({ error: `${e.message}. No se registró ningún cambio.` });
    res.status(500).json({ error: 'La transacción no se completó. No se registró ningún cambio.' });
  } finally {
    if (conn) conn.release();
  }
});

module.exports = router;
