const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.TIDB_HOST,
  port: process.env.TIDB_PORT,
  user: process.env.TIDB_USER,
  password: process.env.TIDB_PASSWORD,
  database: process.env.TIDB_DATABASE,
  ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
  waitForConnections: true,
  connectionLimit: 10,
  connectTimeout: 10000,
  decimalNumbers: true, // DECIMAL llega como número (no como texto) al frontend
  dateStrings: ['DATE'] // las fechas llegan como 'AAAA-MM-DD' (sin corrimientos de zona horaria)
});

// ---- Estado de TiDB ----
// Si TiDB no responde (caída, credenciales inválidas, red) las rutas fallaban con 500 y el frontend no sabía que era
// una caída. Aquí se marca el estado: lo usa el middleware de app.js para responder 503 de forma uniforme.
const CODIGOS_CAIDA = new Set([
  'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNRESET', 'EHOSTUNREACH', 'EPIPE', 'EAI_AGAIN',
  'PROTOCOL_CONNECTION_LOST', 'POOL_CLOSED', 'ER_ACCESS_DENIED_ERROR', 'ER_CON_COUNT_ERROR', 'ER_SERVER_SHUTDOWN'
]);
let caida = false;
const esErrorDeConexion = (e) => !!e && (CODIGOS_CAIDA.has(e.code) || e.fatal === true);

function vigilar(metodo) {
  const original = pool[metodo].bind(pool);
  pool[metodo] = async (...args) => {
    try {
      const r = await original(...args);
      caida = false;
      return r;
    } catch (e) {
      if (esErrorDeConexion(e)) caida = true;
      throw e;
    }
  };
}
['query', 'execute', 'getConnection'].forEach(vigilar);

pool.tidbCaida = () => caida;
// Comprobación activa: detecta la caída (y la recuperación) aunque nadie esté usando la app.
pool.comprobarTidb = async () => {
  try {
    await pool.query({ sql: 'SELECT 1', timeout: 5000 });
    caida = false;
  } catch (e) {
    caida = true;
  }
  return !caida;
};

module.exports = pool;
