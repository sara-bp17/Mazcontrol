const { mongoose } = require('../config/mongodb');

// Foto de un ticket guardada en MongoDB (el disco de muchos hostings es temporal y se borra al reiniciar).
const esquema = new mongoose.Schema({
  archivo: { type: String, required: true },     // <uuid>.<ext>, es lo que aparece en urlFoto
  negocioId: { type: String, required: true },
  contentType: String,
  datos: { type: Buffer, required: true },
  creadoEn: { type: Date, default: Date.now }
});
esquema.index({ archivo: 1, negocioId: 1 }, { unique: true });

module.exports = mongoose.model('FotoTicket', esquema);
