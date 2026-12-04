const pool = require('../config/tidb');

const VENTANA_DIAS = 30;

// Consumo diario promedio de los últimos 30 días por producto (suma de salidas / 30).
// Devuelve un Map(productoId -> consumoPromedioDiario).
async function consumoPromedio30Dias(negocioId, db = pool) {
  const [filas] = await db.query(
    `SELECT producto_id, SUM(cantidad) AS total
     FROM movimientos_inventario
     WHERE negocio_id = ? AND tipo = 'salida' AND fecha >= (CURDATE() - INTERVAL ? DAY)
     GROUP BY producto_id`,
    [negocioId, VENTANA_DIAS]
  );
  return new Map(filas.map((f) => [f.producto_id, Number(f.total) / VENTANA_DIAS]));
}

// Días de stock restantes = stock_actual / consumo_promedio_diario_30_dias (null si no hay consumo que lo estime).
function diasStockRestantes(stockActual, consumoDiario) {
  if (!consumoDiario || consumoDiario <= 0) return null;
  return Math.floor((Number(stockActual) / consumoDiario) * 10) / 10;
}

// Historial de movimientos de inventario (entradas y salidas).
async function consultarMovimientos(negocioId, { productoId, tipo, desde, hasta, limite = 200 } = {}) {
  const params = [negocioId];
  let sql = `SELECT mi.id, mi.producto_id AS productoId, p.nombre AS producto, p.unidad, mi.tipo, mi.cantidad, mi.fecha,
                    mi.motivo, mi.nota, mi.gasto_id AS gastoId, mi.ingreso_id AS ingresoId
             FROM movimientos_inventario mi LEFT JOIN productos p ON p.id = mi.producto_id
             WHERE mi.negocio_id = ?`;
  if (productoId) { sql += ' AND mi.producto_id = ?'; params.push(productoId); }
  if (tipo) { sql += ' AND mi.tipo = ?'; params.push(tipo); }
  if (desde) { sql += ' AND mi.fecha >= ?'; params.push(desde); }
  if (hasta) { sql += ' AND mi.fecha <= ?'; params.push(hasta); }
  sql += ' ORDER BY mi.fecha DESC, mi.id DESC LIMIT ?';
  params.push(Math.min(Math.max(Number(limite) || 200, 1), 1000));
  const [filas] = await pool.query(sql, params);
  return filas;
}

module.exports = { consumoPromedio30Dias, diasStockRestantes, consultarMovimientos, VENTANA_DIAS };
