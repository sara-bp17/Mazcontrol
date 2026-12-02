const { mongoose } = require('../config/mongodb');

module.exports = mongoose.model('PlantillaGiro', new mongoose.Schema({
  giro: { type: String, unique: true },
  productos: [{ nombre: String, unidad: String, campos: mongoose.Schema.Types.Mixed }],
  categorias: [{ nombre: String, tipo: String }],
  presupuestoSugerido: Number
}));