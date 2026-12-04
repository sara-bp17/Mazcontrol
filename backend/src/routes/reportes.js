const router = require('express').Router();
const pool = require('../config/tidb');
const auth = require('../middleware/auth');
const { resumenPresupuesto } = require('../services/presupuesto');

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// Genera los "cubos" del periodo pedido (mensual: 6 meses, trimestral: 4 trimestres, anual: 3 años) terminando hoy.
function construirCubos(periodo, hoy = new Date()) {
  const y = hoy.getUTCFullYear();
  const m = hoy.getUTCMonth(); // 0-11
  const cubos = [];
  if (periodo === 'anual') {
    for (let i = 2; i >= 0; i--) cubos.push({ clave: String(y - i), etiqueta: String(y - i), desde: `${y - i}-01-01` });
  } else if (periodo === 'trimestral') {
    let q = Math.floor(m / 3);
    let anio = y;
    const lista = [];
    for (let i = 0; i < 4; i++) {
      lista.unshift({ clave: `${anio}-Q${q + 1}`, etiqueta: `T${q + 1} ${anio}`, desde: `${anio}-${String(q * 3 + 1).padStart(2, '0')}-01` });
      q -= 1;
      if (q < 0) { q = 3; anio -= 1; }
    }
    cubos.push(...lista);
  } else {
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(y, m - i, 1));
      const mes = String(d.getUTCMonth() + 1).padStart(2, '0');
      cubos.push({ clave: `${d.getUTCFullYear()}-${mes}`, etiqueta: `${MESES[d.getUTCMonth()]} ${d.getUTCFullYear()}`, desde: `${d.getUTCFullYear()}-${mes}-01` });
    }
  }
  return cubos;
}

function claveDeMes(mes, periodo) { // mes = 'AAAA-MM'
  if (periodo === 'anual') return mes.slice(0, 4);
  if (periodo === 'trimestral') return `${mes.slice(0, 4)}-Q${Math.floor((Number(mes.slice(5)) - 1) / 3) + 1}`;
  return mes;
}

// GET /api/reportes[?periodo=mensual|trimestral|anual]
// -> serie de ingresos vs gastos por periodo, dona de gastos por categoría y resumen del presupuesto del mes actual
router.get('/', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  const periodo = ['mensual', 'trimestral', 'anual'].includes(req.query.periodo) ? req.query.periodo : 'mensual';

  try {
    const cubos = construirCubos(periodo);
    const desde = cubos[0].desde;

    const consultaMes = (tabla) => pool.query(
      `SELECT DATE_FORMAT(fecha, '%Y-%m') AS mes, SUM(monto) AS total FROM ${tabla}
       WHERE negocio_id = ? AND fecha >= ? GROUP BY DATE_FORMAT(fecha, '%Y-%m')`,
      [negocioId, desde]
    );
    const [[ingresos], [gastos], [porCategoria]] = await Promise.all([
      consultaMes('ingresos'),
      consultaMes('gastos'),
      pool.query(
        `SELECT COALESCE(c.nombre, 'Sin categoría') AS categoria, SUM(g.monto) AS total
         FROM gastos g LEFT JOIN categorias c ON c.id = g.categoria_id
         WHERE g.negocio_id = ? AND g.fecha >= ? GROUP BY COALESCE(c.nombre, 'Sin categoría') ORDER BY total DESC`,
        [negocioId, desde]
      ),
    ]);

    const serie = cubos.map((c) => ({ clave: c.clave, etiqueta: c.etiqueta, ingresos: 0, gastos: 0, balance: 0 }));
    const indice = new Map(serie.map((s) => [s.clave, s]));
    for (const f of ingresos) { const s = indice.get(claveDeMes(f.mes, periodo)); if (s) s.ingresos += Number(f.total); }
    for (const f of gastos) { const s = indice.get(claveDeMes(f.mes, periodo)); if (s) s.gastos += Number(f.total); }
    for (const s of serie) s.balance = Math.round((s.ingresos - s.gastos) * 100) / 100;

    const totales = serie.reduce((a, s) => ({ ingresos: a.ingresos + s.ingresos, gastos: a.gastos + s.gastos }), { ingresos: 0, gastos: 0 });

    res.json({
      periodo,
      serie,
      gastosPorCategoria: porCategoria.map((f) => ({ categoria: f.categoria, total: Number(f.total) })),
      totales: { ...totales, balance: totales.ingresos - totales.gastos },
      presupuestoMesActual: await resumenPresupuesto(negocioId, new Date().toISOString().slice(0, 7)),
    });
  } catch (e) {
    console.error('Error al generar reportes:', e.message);
    res.status(500).json({ error: 'No se pudieron generar los reportes' });
  }
});

module.exports = router;
