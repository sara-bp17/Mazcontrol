const pool = require('../config/tidb');
const { mongoose } = require('../config/mongodb');
const DetalleMovimiento = require('../models/DetalleMovimiento');

function iniciarReintentoMongo() {
  setInterval(async () => {
    if (mongoose.connection.readyState !== 1) return;

    try {
      const [pendientes] = await pool.query(
        'SELECT * FROM gastos WHERE detalles_pendientes = TRUE LIMIT 50'
      );

      for (const g of pendientes) {
        await DetalleMovimiento.create({
          movimientoId: g.id,
          negocioId: g.negocio_id,
          tipo: 'gasto',
          observaciones: g.concepto || '',
          ticket: g.ticket_url ? { urlFoto: g.ticket_url } : {}
        });

        await pool.query('UPDATE gastos SET detalles_pendientes = FALSE WHERE id = ?', [g.id]);
      }

      if (pendientes.length > 0) {
        console.log(`Reintento MongoDB: ${pendientes.length} detalles sincronizados.`);
      }
    } catch (err) {
      console.error('Error en reintento de detalles hacia MongoDB:', err.message);
    }
  }, 5 * 60 * 1000); // cada 5 minutos
}

module.exports = { iniciarReintentoMongo };