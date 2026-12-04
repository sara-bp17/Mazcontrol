const { randomUUID } = require('crypto');
const pool = require('../config/tidb');
const DetalleMovimiento = require('../models/DetalleMovimiento');
const ProductoExtra = require('../models/ProductoExtra');
const { mongoDisponible, conTimeout } = require('./mongoSeguro');

async function encolar(tipo, negocioId, referenciaId, payload, db = pool) {
  await db.query(
    'INSERT INTO sync_pendientes (id, negocio_id, tipo, referencia_id, payload) VALUES (?, ?, ?, ?, ?)',
    [randomUUID(), negocioId, tipo, referenciaId, JSON.stringify(payload || {})]
  );
}

// Guarda el detalle flexible (observaciones, ticket/OCR) de un gasto o ingreso en MongoDB.
// Si MongoDB falla, marca detalles_pendientes = TRUE en TiDB y deja el detalle en la cola para reintentarlo.
// Devuelve true si quedó guardado en MongoDB, false si quedó pendiente.
// Escribe el detalle en MongoDB actualizando solo los campos presentes (no pisa el ticket al editar observaciones).
async function aplicarDetalle(datos) {
  const { movimientoId, negocioId, tipo, observaciones, ticket } = datos;
  const set = {};
  if (observaciones !== undefined) set.observaciones = observaciones;
  for (const [k, v] of Object.entries(ticket || {})) set[`ticket.${k}`] = v;
  await conTimeout(
    DetalleMovimiento.updateOne(
      { movimientoId, negocioId, tipo },
      { $set: set, $setOnInsert: { movimientoId, negocioId, tipo } },
      { upsert: true }
    ).maxTimeMS(3000)
  );
}

async function guardarDetalle({ tipo, movimientoId, negocioId, observaciones, ticket, db = pool }) {
  const datos = {
    movimientoId,
    negocioId,
    tipo,
    observaciones: observaciones === undefined ? undefined : observaciones || '',
    ticket: ticket || {},
  };
  try {
    if (!mongoDisponible()) throw new Error('MongoDB desconectado');
    await aplicarDetalle(datos);
    return true;
  } catch (err) {
    console.warn(`Detalle de ${tipo} ${movimientoId} pendiente (MongoDB): ${err.message}`);
    const tabla = tipo === 'gasto' ? 'gastos' : 'ingresos';
    try {
      await db.query(`UPDATE ${tabla} SET detalles_pendientes = TRUE WHERE id = ? AND negocio_id = ?`, [movimientoId, negocioId]);
      await encolar('detalle', negocioId, movimientoId, datos, db);
    } catch (e) {
      console.error('No se pudo registrar el detalle pendiente:', e.message);
    }
    return false;
  }
}

// Guarda los campos personalizados de un producto (ProductoExtra); si MongoDB cae, quedan en cola.
async function guardarProductoExtra({ productoId, negocioId, campos, db = pool }) {
  if (!campos || typeof campos !== 'object') return true;
  try {
    if (!mongoDisponible()) throw new Error('MongoDB desconectado');
    await conTimeout(
      ProductoExtra.findOneAndUpdate({ productoId, negocioId }, { productoId, negocioId, campos }, { upsert: true }).maxTimeMS(3000)
    );
    return true;
  } catch (err) {
    console.warn(`Campos extra del producto ${productoId} pendientes (MongoDB): ${err.message}`);
    try {
      await encolar('producto_extra', negocioId, productoId, { productoId, negocioId, campos }, db);
    } catch (e) {
      console.error('No se pudo encolar el producto extra:', e.message);
    }
    return false;
  }
}

// Solo se aceptan los campos conocidos del ticket (evita guardar basura arbitraria en MongoDB).
function limpiarTicket(t) {
  if (!t || typeof t !== 'object') return {};
  const salida = {};
  if (typeof t.urlFoto === 'string' && t.urlFoto.length < 500) salida.urlFoto = t.urlFoto;
  if (typeof t.textoOCR === 'string') salida.textoOCR = t.textoOCR.slice(0, 20000);
  if (Array.isArray(t.productosDetectados)) salida.productosDetectados = t.productosDetectados.slice(0, 200);
  if (Number.isFinite(Number(t.confianza))) salida.confianza = Number(t.confianza);
  return salida;
}

module.exports = { encolar, aplicarDetalle, guardarDetalle, guardarProductoExtra, limpiarTicket };
