// Respaldo lógico de Mazcontrol: TiDB -> tidb.sql  y  MongoDB -> mongodb/<coleccion>.json
// Uso (desde /backend):  npm run respaldo [-- carpeta_destino]
// Por defecto escribe en  <carpeta de respaldos>/AAAA-MM-DD_HHMMSS/  (BACKUP_DIR o <raiz del proyecto>/backups)
// Solo LEE de las bases; no modifica nada. (La misma lógica corre sola dentro del servidor: services/respaldo.js)
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const path = require('path');
const pool = require('../src/config/tidb');
const { conectarMongo, mongoose } = require('../src/config/mongodb');
const { crearRespaldo, carpetaRespaldos, marcaDeTiempo } = require('../src/services/respaldo');

(async () => {
  const destino = process.argv[2] ? path.resolve(process.argv[2]) : path.join(carpetaRespaldos(), marcaDeTiempo());
  console.log(`Respaldando en ${destino}`);
  try { await conectarMongo(); } catch (e) { /* el error de Mongo se reporta dentro de crearRespaldo */ }
  const { errores } = await crearRespaldo(destino, console.log);
  errores.forEach((e) => console.error('Falló el respaldo de', e));
  await pool.end();
  await mongoose.disconnect().catch(() => {});
  console.log(errores.length === 0 ? 'Respaldo completo.' : 'Respaldo incompleto: revisa los errores de arriba.');
  process.exitCode = errores.length ? 1 : 0;
})();
