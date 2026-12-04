const router = require('express').Router();
const auth = require('../middleware/auth');
const { consultarMovimientos } = require('../services/inventario');
const { fechaValida } = require('../services/validaciones');

// GET /api/inventario/movimientos[?productoId=&tipo=entrada|salida&desde=AAAA-MM-DD&hasta=AAAA-MM-DD&limite=]
router.get('/movimientos', auth, async (req, res) => {
  const { productoId, tipo, desde, hasta, limite } = req.query;
  if (tipo && !['entrada', 'salida'].includes(tipo)) return res.status(400).json({ error: 'El tipo debe ser entrada o salida' });
  if ((desde && !fechaValida(desde)) || (hasta && !fechaValida(hasta))) {
    return res.status(400).json({ error: 'Las fechas deben tener formato AAAA-MM-DD' });
  }
  try {
    res.json(await consultarMovimientos(req.usuario.negocioId, { productoId, tipo, desde, hasta, limite }));
  } catch (e) {
    console.error('Error al listar movimientos de inventario:', e.message);
    res.status(500).json({ error: 'No se pudo obtener el historial de inventario' });
  }
});

module.exports = router;
