const { mongoose } = require('../config/mongodb');

module.exports = mongoose.model('DetalleMovimiento', new mongoose.Schema({
  movimientoId: String,   // mismo ID del gasto o ingreso en TiDB
  negocioId: String,
  tipo: String,           // 'gasto' o 'ingreso'
  observaciones: String,
  ticket: {
    urlFoto: String,
    textoOCR: String,
    productosDetectados: Array,
    confianza: Number
  }
}));