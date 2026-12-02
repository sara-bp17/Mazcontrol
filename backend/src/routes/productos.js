const ProductoExtra = require('../models/ProductoExtra');

// Al crear (POST /api/productos) o editar (PUT /api/productos/:id):
if (req.body.campos) {
  await ProductoExtra.findOneAndUpdate(
    { productoId, negocioId: req.negocioId },
    { productoId, negocioId: req.negocioId, campos: req.body.campos },
    { upsert: true, new: true }
  );
}