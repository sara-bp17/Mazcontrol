const { mongoose } = require('../config/mongodb');

module.exports = mongoose.model('ProductoExtra', new mongoose.Schema({
  productoId: String,     // mismo ID del producto en TiDB
  negocioId: String,
  campos: mongoose.Schema.Types.Mixed  // marca, tamaño, caducidad, merma...
}));