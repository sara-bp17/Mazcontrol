// Respaldo lógico de Mazcontrol (TiDB -> tidb.sql, MongoDB -> mongodb/<coleccion>.json).
// Lo usan el script `npm run respaldo` y el planificador automático dentro del servidor.
// Solo LEE de las bases; no modifica nada.
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2');
const pool = require('../config/tidb');
const { mongoose } = require('../config/mongodb');

// Orden de restauración respetando dependencias lógicas (padres primero)
const TABLAS = ['negocios', 'usuarios', 'categorias', 'productos', 'gastos', 'ingresos', 'movimientos_inventario', 'presupuestos', 'sync_pendientes'];
const COLECCIONES = ['plantillagiros', 'productoextras', 'detallemovimientos', 'fototickets'];
const SEPARADOR = '\n-- @@\n'; // separa sentencias para que restaurar.js las ejecute una por una
const LOTE = 500;
const PATRON_CARPETA = /^\d{4}-\d{2}-\d{2}_\d{6}$/;

function marcaDeTiempo(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// Carpeta raíz de respaldos: BACKUP_DIR (ruta absoluta o relativa a backend/) o <proyecto>/backups
function carpetaRespaldos() {
  const configurada = process.env.BACKUP_DIR;
  if (configurada) return path.resolve(path.join(__dirname, '../..'), configurada);
  return path.join(__dirname, '../../..', 'backups');
}

async function respaldarTiDB(destino, log) {
  const partes = [`-- Respaldo lógico de TiDB - ${new Date().toISOString()}`, '-- Restaurar con: npm run restaurar -- <carpeta>'];
  for (const tabla of TABLAS) {
    const [[def]] = await pool.query(`SHOW CREATE TABLE \`${tabla}\``);
    partes.push(`DROP TABLE IF EXISTS \`${tabla}\``);
    partes.push(def['Create Table']);
    const [filas] = await pool.query(`SELECT * FROM \`${tabla}\``);
    for (let i = 0; i < filas.length; i += LOTE) {
      const lote = filas.slice(i, i + LOTE);
      const columnas = Object.keys(lote[0]).map((c) => `\`${c}\``).join(', ');
      const valores = lote.map((f) => '(' + Object.values(f).map((v) => mysql.escape(v)).join(', ') + ')').join(',\n  ');
      partes.push(`INSERT INTO \`${tabla}\` (${columnas}) VALUES\n  ${valores}`);
    }
    log(`  TiDB  ${tabla}: ${filas.length} filas`);
  }
  fs.writeFileSync(path.join(destino, 'tidb.sql'), partes.join(SEPARADOR) + '\n', 'utf8');
}

async function respaldarMongo(destino, log) {
  if (mongoose.connection.readyState !== 1) throw new Error('MongoDB no está conectado');
  const { EJSON } = mongoose.mongo.BSON;
  const carpeta = path.join(destino, 'mongodb');
  fs.mkdirSync(carpeta, { recursive: true });
  for (const nombre of COLECCIONES) {
    const docs = await mongoose.connection.db.collection(nombre).find({}).toArray();
    fs.writeFileSync(path.join(carpeta, `${nombre}.json`), EJSON.stringify(docs, null, 2, { relaxed: false }), 'utf8');
    log(`  Mongo ${nombre}: ${docs.length} documentos`);
  }
}

// Crea un respaldo completo. Devuelve { destino, errores: [] }. No cierra las conexiones.
async function crearRespaldo(destino, log = () => {}) {
  fs.mkdirSync(destino, { recursive: true });
  const errores = [];
  try { await respaldarTiDB(destino, log); } catch (e) { errores.push(`TiDB: ${e.message}`); }
  try { await respaldarMongo(destino, log); } catch (e) { errores.push(`MongoDB: ${e.message}`); }
  return { destino, errores };
}

// Borra carpetas de respaldo (formato AAAA-MM-DD_HHMMSS) de más de `dias` días. Devuelve los nombres borrados.
function limpiarAntiguos(raiz, dias) {
  const borrados = [];
  if (!fs.existsSync(raiz)) return borrados;
  const limite = Date.now() - dias * 24 * 3600 * 1000;
  for (const e of fs.readdirSync(raiz, { withFileTypes: true })) {
    if (!e.isDirectory() || !PATRON_CARPETA.test(e.name)) continue;
    const ruta = path.join(raiz, e.name);
    if (fs.statSync(ruta).mtimeMs < limite) {
      fs.rmSync(ruta, { recursive: true, force: true });
      borrados.push(e.name);
    }
  }
  return borrados;
}

// ¿Ya hay un respaldo completo hoy? (carpeta con la fecha de hoy y tidb.sql dentro)
function hayRespaldoDeHoy(raiz) {
  if (!fs.existsSync(raiz)) return false;
  const hoy = marcaDeTiempo().slice(0, 10);
  return fs.readdirSync(raiz, { withFileTypes: true }).some(
    (e) => e.isDirectory() && PATRON_CARPETA.test(e.name) && e.name.startsWith(hoy) && fs.existsSync(path.join(raiz, e.name, 'tidb.sql'))
  );
}

let enCurso = false;

// Respaldo automático: crea la carpeta con fecha, y si algo falla la deja marcada como incompleta (se reintenta luego).
async function respaldoAutomatico() {
  if (enCurso) return;
  enCurso = true;
  const raiz = carpetaRespaldos();
  const dias = Number(process.env.BACKUP_DIAS) > 0 ? Number(process.env.BACKUP_DIAS) : 30;
  const log = (m) => console.log(`[respaldo] ${m}`);
  try {
    const destino = path.join(raiz, marcaDeTiempo());
    log(`Iniciando respaldo diario en ${destino}`);
    const r = await crearRespaldo(destino, log);
    if (r.errores.length) {
      // Si TiDB (lo crítico) falló, se descarta la carpeta para que se reintente; si solo falló Mongo se conserva.
      if (!fs.existsSync(path.join(destino, 'tidb.sql'))) fs.rmSync(destino, { recursive: true, force: true });
      log(`Respaldo incompleto: ${r.errores.join(' | ')}`);
    } else {
      log('Respaldo completo.');
    }
    const borrados = limpiarAntiguos(raiz, dias);
    if (borrados.length) log(`Borrados ${borrados.length} respaldos de más de ${dias} días`);
  } catch (e) {
    log(`Error: ${e.message}`);
  } finally {
    enCurso = false;
  }
}

// Planificador: revisa cada 15 min; a partir de BACKUP_HORA (0-23, hora del servidor, por defecto 3) hace
// un respaldo si hoy aún no hay. Así, si el servidor estaba apagado o reiniciando a esa hora, lo hace al volver.
function iniciarRespaldoAutomatico() {
  if (String(process.env.BACKUP_AUTO || 'true').toLowerCase() === 'false') {
    console.log('[respaldo] Respaldo automático desactivado (BACKUP_AUTO=false)');
    return;
  }
  const hora = Number.isInteger(Number(process.env.BACKUP_HORA)) && process.env.BACKUP_HORA !== '' ? Number(process.env.BACKUP_HORA) : 3;
  const revisar = () => {
    if (new Date().getHours() >= hora && !hayRespaldoDeHoy(carpetaRespaldos())) respaldoAutomatico();
  };
  setTimeout(revisar, 60 * 1000).unref();            // 1 min después de arrancar
  setInterval(revisar, 15 * 60 * 1000).unref();      // luego cada 15 min
  console.log(`[respaldo] Respaldo automático diario activo (a partir de las ${hora}:00, en ${carpetaRespaldos()})`);
}

module.exports = { crearRespaldo, respaldoAutomatico, iniciarRespaldoAutomatico, limpiarAntiguos, carpetaRespaldos, marcaDeTiempo };
