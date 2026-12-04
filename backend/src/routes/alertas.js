const router = require('express').Router();
const pool = require('../config/tidb');
const auth = require('../middleware/auth');
const { resumenPresupuesto } = require('../services/presupuesto');
const { consumoPromedio30Dias, diasStockRestantes } = require('../services/inventario');

const UMBRAL_AVISO = 80;      // % del presupuesto
const UMBRAL_CRITICO = 100;
const DIAS_AVISO_STOCK = 7;   // días de stock restantes

// GET /api/alertas -> alertas reales de presupuesto y stock (alimenta la campana de todas las pantallas)
router.get('/', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  const mes = new Date().toISOString().slice(0, 7);
  const alertas = [];

  try {
    const pres = await resumenPresupuesto(negocioId, mes);
    if (pres.porcentaje !== null && pres.porcentaje >= UMBRAL_AVISO) {
      const critico = pres.porcentaje >= UMBRAL_CRITICO;
      alertas.push({
        tipo: 'presupuesto',
        nivel: critico ? 'critico' : 'aviso',
        mensaje: critico
          ? `Superaste tu presupuesto mensual: llevas el ${pres.porcentaje}% (${pres.gastadoMes} de ${pres.montoMensual})`
          : `Estás cerca de tu presupuesto mensual: llevas el ${pres.porcentaje}%`,
        porcentaje: pres.porcentaje,
        enlace: 'presupuestos.html',
      });
    }
    for (const c of pres.categorias) {
      if (c.porcentaje !== null && c.porcentaje >= UMBRAL_AVISO) {
        const critico = c.porcentaje >= UMBRAL_CRITICO;
        alertas.push({
          tipo: 'presupuesto_categoria',
          nivel: critico ? 'critico' : 'aviso',
          mensaje: `${c.nombre}: ${critico ? 'superaste' : 'te acercas a'} su presupuesto (${c.porcentaje}%)`,
          porcentaje: c.porcentaje,
          categoriaId: c.categoriaId,
          enlace: 'presupuestos.html',
        });
      }
    }

    const [productos] = await pool.query(
      'SELECT id, nombre, unidad, stock_actual, stock_minimo FROM productos WHERE negocio_id = ? AND activo = TRUE',
      [negocioId]
    );
    const consumo = await consumoPromedio30Dias(negocioId);
    for (const p of productos) {
      const stock = Number(p.stock_actual);
      const minimo = Number(p.stock_minimo);
      const dias = diasStockRestantes(stock, consumo.get(p.id));
      if (stock <= minimo) {
        alertas.push({
          tipo: 'stock',
          nivel: stock <= 0 ? 'critico' : 'aviso',
          mensaje: stock <= 0 ? `${p.nombre}: sin existencias` : `${p.nombre}: stock bajo (${stock} ${p.unidad}, mínimo ${minimo})`,
          productoId: p.id,
          enlace: 'inventario.html',
        });
      } else if (dias !== null && dias <= DIAS_AVISO_STOCK) {
        alertas.push({
          tipo: 'stock_dias',
          nivel: 'aviso',
          mensaje: `${p.nombre}: te alcanza para ~${dias} día(s) según tu consumo de 30 días`,
          productoId: p.id,
          enlace: 'inventario.html',
        });
      }
    }

    const orden = { critico: 0, aviso: 1 };
    alertas.sort((a, b) => orden[a.nivel] - orden[b.nivel]);
    res.json({ hayAlertas: alertas.length > 0, total: alertas.length, alertas });
  } catch (e) {
    console.error('Error al calcular alertas:', e.message);
    res.status(500).json({ error: 'No se pudieron calcular las alertas' });
  }
});

module.exports = router;
