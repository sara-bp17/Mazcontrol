const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

const mongoose = require('mongoose');

// Si MongoDB no está conectado, las operaciones fallan de inmediato en lugar de quedarse en cola.
mongoose.set('bufferCommands', false);

async function conectarMongo() {
  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 8000
  });
}

// Si la conexión inicial falla (p. ej. Mongo estaba caído al arrancar el servidor), mongoose no vuelve a intentarlo solo.
// Esto reintenta cada 30 s mientras no haya conexión; una vez conectado, el driver se reconecta por su cuenta.
function mantenerConexionMongo() {
  const intentar = () => {
    if (mongoose.connection.readyState !== 0) return; // 1 = conectado, 2 = conectando
    conectarMongo().catch((err) => console.log('Error MongoDB:', err.message));
  };
  intentar();
  setInterval(intentar, 30 * 1000).unref();
}

module.exports = { conectarMongo, mantenerConexionMongo, mongoose };
