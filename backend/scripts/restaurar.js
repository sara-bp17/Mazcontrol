// Restaura un respaldo hecho con respaldo.js. ORDEN: primero TiDB, luego MongoDB.
// Uso (desde /backend):  npm run restaurar -- <carpeta_del_respaldo> --confirmar [--solo-tidb | --solo-mongo]
// ¡CUIDADO!: la restauración de TiDB BORRA y recrea las tablas del respaldo (DROP TABLE IF EXISTS).
// Por eso exige el parámetro --confirmar.
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const fs = require('fs');
const path = require('path');
const pool = require('../src/config/tidb');
const { conectarMongo, mongoose } = require('../src/config/mongodb');

const SEPARADOR = '\n-- @@\n';
const COLECCIONES = ['plantillagiros', 'productoextras', 'detallemovimientos', 'fototickets'];

async function restaurarTiDB(carpeta) {
  const sql = fs.readFileSync(path.join(carpeta, 'tidb.sql'), 'utf8');
  const sentencias = sql.split(SEPARADOR).map((s) => s.trim()).filter((s) => s && !s.startsWith('-- Respaldo'));
  for (const s of sentencias) await pool.query(s);
  console.log(`TiDB restaurado (${sentencias.length} sentencias).`);
}

async function restaurarMongo(carpeta) {
  const { EJSON } = mongoose.mongo.BSON;
  for (const nombre of COLECCIONES) {
    const archivo = path.join(carpeta, 'mongodb', `${nombre}.json`);
    if (!fs.existsSync(archivo)) { console.warn(`Sin archivo para ${nombre}, se omite.`); continue; }
    const docs = EJSON.parse(fs.readFileSync(archivo, 'utf8'));
    const col = mongoose.connection.db.collection(nombre);
    for (const d of docs) await col.replaceOne({ _id: d._id }, d, { upsert: true });
    console.log(`MongoDB ${nombre}: ${docs.length} documentos restaurados.`);
  }
}

(async () => {
  const args = process.argv.slice(2);
  const carpeta = args.find((a) => !a.startsWith('--'));
  if (!carpeta || !args.includes('--confirmar')) {
    console.error('Uso: npm run restaurar -- <carpeta_del_respaldo> --confirmar [--solo-tidb | --solo-mongo]');
    console.error('Esto reemplaza los datos actuales por los del respaldo.');
    process.exit(1);
  }
  const dir = path.resolve(carpeta);
  let codigo = 0;
  try {
    if (!args.includes('--solo-mongo')) await restaurarTiDB(dir);       // 1) TiDB primero
    if (!args.includes('--solo-tidb')) {                                  // 2) luego MongoDB
      await conectarMongo();
      await restaurarMongo(dir);
    }
    console.log('Restauración completa.');
  } catch (e) {
    console.error('Error al restaurar:', e.message);
    codigo = 1;
  } finally {
    await pool.end();
    await mongoose.disconnect().catch(() => {});
    process.exitCode = codigo;
  }
})();
