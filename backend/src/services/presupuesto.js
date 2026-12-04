const pool = require('../config/tidb');

// Resumen del presupuesto de un mes (AAAA-MM). Solo cuenta los gastos de ESE mes.
// Si el mes no tiene presupuesto general propio, usa el más reciente anterior (el presupuesto se arrastra mes a mes).
async function resumenPresupuesto(negocioId, mes) {
  const [generales] = await pool.query(
    `SELECT monto, mes FROM presupuestos
     WHERE negocio_id = ? AND categoria_id IS NULL AND mes <= ?
     ORDER BY mes DESC LIMIT 1`,
    [negocioId, mes]
  );
  const montoMensual = generales[0] ? Number(generales[0].monto) : 0;

  const [[tot]] = await pool.query(
    "SELECT COALESCE(SUM(monto), 0) AS total FROM gastos WHERE negocio_id = ? AND DATE_FORMAT(fecha, '%Y-%m') = ?",
    [negocioId, mes]
  );
  const gastadoMes = Number(tot.total);

  const [categorias] = await pool.query(
    `SELECT c.id AS categoriaId, c.nombre,
            COALESCE((SELECT p.monto FROM presupuestos p WHERE p.negocio_id = c.negocio_id AND p.categoria_id = c.id AND p.mes <= ?
                      ORDER BY p.mes DESC LIMIT 1), 0) AS monto,
            COALESCE((SELECT SUM(g.monto) FROM gastos g WHERE g.negocio_id = c.negocio_id AND g.categoria_id = c.id
                      AND DATE_FORMAT(g.fecha, '%Y-%m') = ?), 0) AS gastado
     FROM categorias c WHERE c.negocio_id = ? AND c.tipo = 'gasto' ORDER BY c.nombre`,
    [mes, mes, negocioId]
  );

  const pct = (gastado, monto) => (monto > 0 ? Math.round((gastado / monto) * 1000) / 10 : null);

  return {
    mes,
    montoMensual,
    gastadoMes,
    disponible: montoMensual - gastadoMes,
    porcentaje: pct(gastadoMes, montoMensual),
    categorias: categorias.map((c) => ({
      categoriaId: c.categoriaId,
      nombre: c.nombre,
      monto: Number(c.monto),
      gastado: Number(c.gastado),
      porcentaje: pct(Number(c.gastado), Number(c.monto)),
    })),
  };
}

module.exports = { resumenPresupuesto };
