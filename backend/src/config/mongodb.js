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

module.exports = { conectarMongo, mongoose };
