const router = require('express').Router();
const crypto = require('crypto');
const pool = require('../config/tidb');
const auth = require('../middleware/auth');
const DetalleMovimiento = require('../models/DetalleMovimiento');
const { mongoDisponible, conTimeout } = require('../services/mongoSeguro');
const { guardarDetalle, limpiarTicket } = require('../services/detalles');
const { validarCategoria, fechaValida, REGEX_MES } = require('../services/validaciones');

const TABLAS = { gasto: 'gastos', ingreso: 'ingresos' };

// GET /api/movimientos[?tipo=&mes=AAAA-MM&categoriaId=] -> Historial combinado de ingresos y gastos (con categoría)
router.get('/', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  const { tipo, mes, categoriaId } = req.query;

  if (tipo && !TABLAS[tipo]) return res.status(400).json({ error: 'El tipo debe ser gasto o ingreso' });
  if (mes && !REGEX_MES.test(mes)) return res.status(400).json({ error: 'El mes debe tener formato AAAA-MM' });

  const subconsulta = (t) => {
    const tabla = TABLAS[t];
    let sql = `SELECT m.id, '${t}' AS tipo, m.monto, m.fecha, m.concepto, m.creado_en,
                      m.categoria_id, c.nombre AS categoria, m.detalles_pendientes
               FROM ${tabla} m LEFT JOIN categorias c ON c.id = m.categoria_id
               WHERE m.negocio_id = ?`;
    const params = [negocioId];
    if (mes) { sql += " AND DATE_FORMAT(m.fecha, '%Y-%m') = ?"; params.push(mes); }
    if (categoriaId) { sql += ' AND m.categoria_id = ?'; params.push(categoriaId); }
    return { sql: `(${sql})`, params };
  };

  try {
    const partes = Object.keys(TABLAS).filter((t) => !tipo || t === tipo).map(subconsulta);
    const sql = partes.map((p) => p.sql).join(' UNION ALL ') + ' ORDER BY fecha DESC, creado_en DESC';
    const [filas] = await pool.query(sql, partes.flatMap((p) => p.params));
    res.json(filas);
  } catch (e) {
    console.error('Error al obtener movimientos:', e.message);
    res.status(500).json({ error: 'No se pudo cargar el historial de movimientos' });
  }
});

async function buscarMovimiento(negocioId, id, tipo, db = pool, bloquear = false) {
  const tipos = tipo ? [tipo] : Object.keys(TABLAS);
  for (const t of tipos) {
    const [f] = await db.query(
      `SELECT m.*, c.nombre AS categoria FROM ${TABLAS[t]} m LEFT JOIN categorias c ON c.id = m.categoria_id
       WHERE m.id = ? AND m.negocio_id = ?${bloquear ? ' FOR UPDATE' : ''}`,
      [id, negocioId]
    );
    if (f[0]) return { ...f[0], tipo: t };
  }
  return null;
}

// GET /api/movimientos/:id[?tipo=gasto|ingreso] -> Movimiento (TiDB) + su detalle (MongoDB)
router.get('/:id', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  const { tipo } = req.query;
  if (tipo && !TABLAS[tipo]) return res.status(400).json({ error: 'El tipo debe ser gasto o ingreso' });

  try {
    const mov = await buscarMovimiento(negocioId, req.params.id, tipo);
    if (!mov) return res.status(404).json({ error: 'Movimiento no encontrado' });

    const campoInv = mov.tipo === 'gasto' ? 'gasto_id' : 'ingreso_id';
    const [items] = await pool.query(
      `SELECT mi.producto_id AS productoId, p.nombre, p.unidad, mi.cantidad, mi.tipo AS tipoMovimiento, mi.motivo
       FROM movimientos_inventario mi LEFT JOIN productos p ON p.id = mi.producto_id
       WHERE mi.${campoInv} = ? AND mi.negocio_id = ?`,
      [mov.id, negocioId]
    );

    // Detalle flexible en MongoDB: si no está disponible se responde igual con un indicador claro
    let detalles = null;
    let detallesDisponibles = true;
    let mensajeDetalles = null;
    let mensajeTicket = null;
    try {
      if (!mongoDisponible()) throw new Error('MongoDB desconectado');
      detalles = await conTimeout(
        DetalleMovimiento.findOne({ movimientoId: mov.id, negocioId }).lean().maxTimeMS(3000)
      );
      if (!detalles && mov.detalles_pendientes) {
        detallesDisponibles = false;
        mensajeDetalles = 'Detalles pendientes de sincronizar';
        mensajeTicket = 'Ticket no disponible temporalmente';
      }
    } catch (errMongo) {
      detallesDisponibles = false;
      mensajeDetalles = 'Detalles no disponibles por el momento';
      mensajeTicket = 'Ticket no disponible temporalmente';
    }

    res.json({
      id: mov.id,
      tipo: mov.tipo,
      monto: mov.monto,
      fecha: mov.fecha,
      concepto: mov.concepto,
      categoria_id: mov.categoria_id,
      categoria: mov.categoria,
      detalles_pendientes: mov.detalles_pendientes,
      items,
      detalles: detalles
        ? { observaciones: detalles.observaciones || '', ticket: detalles.ticket || {} }
        : null,
      detallesDisponibles,
      mensajeDetalles,
      mensajeTicket,
    });
  } catch (e) {
    console.error('Error al obtener el movimiento:', e.message);
    res.status(500).json({ error: 'No se pudo cargar el movimiento' });
  }
});

// POST /api/movimientos -> Registrar un ingreso o gasto simple (sin inventario)
router.post('/', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  const { tipo, categoria_id, categoriaId, monto, fecha, concepto, observaciones, ticket } = req.body;

  const tipoNormalizado = tipo ? String(tipo).toLowerCase().trim() : 'ingreso';
  const montoNum = Number(monto);

  if (!TABLAS[tipoNormalizado]) {
    return res.status(400).json({ error: 'El tipo debe ser "ingreso" o "gasto"' });
  }
  if (!Number.isFinite(montoNum) || montoNum <= 0) {
    return res.status(400).json({ error: 'El monto debe ser mayor a 0' });
  }
  if (fecha && !fechaValida(fecha)) return res.status(400).json({ error: 'La fecha debe tener formato AAAA-MM-DD' });

  const id = crypto.randomUUID();
  const fechaFinal = fecha || new Date().toISOString().slice(0, 10);
  const conceptoFinal = (concepto || '').trim() || 'Movimiento';
  const categoriaFinal = categoria_id ?? categoriaId ?? null;

  try {
    const errCat = await validarCategoria(categoriaFinal, negocioId, tipoNormalizado);
    if (errCat) return res.status(400).json({ error: errCat });

    await pool.query(
      `INSERT INTO ${TABLAS[tipoNormalizado]} (id, negocio_id, categoria_id, monto, fecha, concepto) VALUES (?, ?, ?, ?, ?, ?)`,
      [id, negocioId, categoriaFinal, montoNum, fechaFinal, conceptoFinal]
    );

    let detallesPendientes = false;
    if (observaciones || ticket) {
      detallesPendientes = !(await guardarDetalle({
        tipo: tipoNormalizado, movimientoId: id, negocioId, observaciones, ticket: limpiarTicket(ticket),
      }));
    }

    return res.status(201).json({
      id,
      tipo: tipoNormalizado,
      negocio_id: negocioId,
      categoria_id: categoriaFinal,
      monto: montoNum,
      fecha: fechaFinal,
      concepto: conceptoFinal,
      detallesPendientes,
    });
  } catch (e) {
    console.error('Error al crear movimiento:', e.message);
    res.status(500).json({ error: 'No se pudo guardar el movimiento' });
  }
});

// PUT /api/movimientos/:id[?tipo=] -> Edita monto, fecha, concepto, categoría y/o observaciones
router.put('/:id', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  const { tipo } = req.query;
  if (tipo && !TABLAS[tipo]) return res.status(400).json({ error: 'El tipo debe ser gasto o ingreso' });

  const { monto, fecha, concepto, observaciones } = req.body;
  const categoria = req.body.categoriaId !== undefined ? req.body.categoriaId : req.body.categoria_id;

  try {
    const mov = await buscarMovimiento(negocioId, req.params.id, tipo);
    if (!mov) return res.status(404).json({ error: 'Movimiento no encontrado' });

    const sets = []; const vals = [];
    if (monto !== undefined) {
      if (!(Number(monto) > 0)) return res.status(400).json({ error: 'El monto debe ser mayor a 0' });
      sets.push('monto = ?'); vals.push(Number(monto));
    }
    if (fecha !== undefined) {
      if (!fechaValida(fecha)) return res.status(400).json({ error: 'La fecha debe tener formato AAAA-MM-DD' });
      sets.push('fecha = ?'); vals.push(fecha);
    }
    if (concepto !== undefined) { sets.push('concepto = ?'); vals.push(String(concepto).trim().slice(0, 200) || null); }
    if (categoria !== undefined) {
      const errCat = await validarCategoria(categoria, negocioId, mov.tipo);
      if (errCat) return res.status(400).json({ error: errCat });
      sets.push('categoria_id = ?'); vals.push(categoria || null);
    }

    if (sets.length) {
      await pool.query(`UPDATE ${TABLAS[mov.tipo]} SET ${sets.join(', ')} WHERE id = ? AND negocio_id = ?`, [...vals, mov.id, negocioId]);
      // La fecha del movimiento de inventario debe seguir a la del gasto/ingreso
      if (fecha !== undefined) {
        const campoInv = mov.tipo === 'gasto' ? 'gasto_id' : 'ingreso_id';
        await pool.query(`UPDATE movimientos_inventario SET fecha = ? WHERE ${campoInv} = ? AND negocio_id = ?`, [fecha, mov.id, negocioId]);
      }
    }

    let detallesPendientes = Boolean(mov.detalles_pendientes);
    if (observaciones !== undefined) {
      detallesPendientes = !(await guardarDetalle({
        tipo: mov.tipo, movimientoId: mov.id, negocioId, observaciones: String(observaciones), ticket: {},
      })) || detallesPendientes;
    }

    res.json({ mensaje: 'Movimiento actualizado', id: mov.id, tipo: mov.tipo, detallesPendientes });
  } catch (e) {
    console.error('Error al editar movimiento:', e.message);
    res.status(500).json({ error: 'No se pudo editar el movimiento' });
  }
});

// DELETE /api/movimientos/:id[?tipo=] -> Anula un movimiento y revierte el stock (dentro de una transacción)
router.delete('/:id', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  const { tipo } = req.query;
  if (tipo && !TABLAS[tipo]) return res.status(400).json({ error: 'El tipo debe ser gasto o ingreso' });

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const mov = await buscarMovimiento(negocioId, req.params.id, tipo, conn, true);
    if (!mov) {
      await conn.rollback();
      return res.status(404).json({ error: 'Movimiento no encontrado' });
    }

    const campoInv = mov.tipo === 'gasto' ? 'gasto_id' : 'ingreso_id';
    const [invs] = await conn.query(
      `SELECT producto_id, tipo, cantidad FROM movimientos_inventario WHERE ${campoInv} = ? AND negocio_id = ?`,
      [mov.id, negocioId]
    );

    for (const inv of invs) {
      // compra (entrada) -> se resta lo que entró; venta (salida) -> se devuelve lo que salió
      const delta = inv.tipo === 'entrada' ? -Number(inv.cantidad) : Number(inv.cantidad);
      const [prod] = await conn.query('SELECT stock_actual FROM productos WHERE id = ? AND negocio_id = ? FOR UPDATE', [inv.producto_id, negocioId]);
      if (prod[0] && Number(prod[0].stock_actual) + delta < 0) {
        const err = new Error('No se puede anular: parte de esa mercancía ya se vendió o se ajustó y el stock quedaría negativo');
        err.http = 409;
        throw err;
      }
      await conn.query('UPDATE productos SET stock_actual = stock_actual + ? WHERE id = ? AND negocio_id = ?', [delta, inv.producto_id, negocioId]);
    }

    await conn.query(`DELETE FROM movimientos_inventario WHERE ${campoInv} = ? AND negocio_id = ?`, [mov.id, negocioId]);
    await conn.query(`DELETE FROM ${TABLAS[mov.tipo]} WHERE id = ? AND negocio_id = ?`, [mov.id, negocioId]);
    await conn.query("DELETE FROM sync_pendientes WHERE referencia_id = ? AND tipo = 'detalle'", [mov.id]);
    await conn.commit();

    // Limpieza del detalle en MongoDB (si no está disponible, queda huérfano pero inofensivo)
    try {
      if (mongoDisponible()) {
        await conTimeout(DetalleMovimiento.deleteMany({ movimientoId: mov.id, negocioId }).maxTimeMS(3000));
      }
    } catch (errMongo) {
      console.warn('No se pudo borrar el detalle en MongoDB:', errMongo.message);
    }

    res.json({ mensaje: 'Movimiento eliminado', stockRevertido: invs.length > 0 });
  } catch (e) {
    if (conn) await conn.rollback();
    if (e.http) return res.status(e.http).json({ error: e.message });
    console.error('Error al eliminar movimiento:', e.message);
    res.status(500).json({ error: 'La transacción no se completó. No se registró ningún cambio.' });
  } finally {
    if (conn) conn.release();
  }
});

module.exports = router;
