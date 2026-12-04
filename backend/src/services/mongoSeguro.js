const { mongoose } = require('../config/mongodb');

const TIMEOUT_MONGO_MS = 3000;

function mongoDisponible() {
  return mongoose.connection.readyState === 1;
}

// Corta cualquier operación de MongoDB que tarde más de `ms` para degradar rápido en vez de colgarse ~30 s.
function conTimeout(promesa, ms = TIMEOUT_MONGO_MS) {
  let temporizador;
  const limite = new Promise((_, reject) => {
    temporizador = setTimeout(() => reject(new Error(`MongoDB tardó más de ${ms} ms`)), ms);
  });
  return Promise.race([promesa, limite]).finally(() => clearTimeout(temporizador));
}

module.exports = { mongoDisponible, conTimeout, TIMEOUT_MONGO_MS };
