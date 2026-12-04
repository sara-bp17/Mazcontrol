const pool = require('../config/tidb');
const { randomUUID } = require('crypto');
const { aplicarDetalle } = require('./detalles');
const ProductoExtra = require('../models/ProductoExtra');
const PlantillaGiro = require('../models/PlantillaGiro');
const { mongoDisponible, conTimeout } = require('./mongoSeguro');

const INTERVALO_MS = 5 * 60 * 1000; // cada 5 minutos
const LOTE = 50;

async function sincronizarDetalle(p) {
  await aplicarDetalle(p);
  const tabla = p.tipo === 'gasto' ? 'gastos' : 'ingresos';
  await pool.query(`UPDATE ${tabla} SET detalles_pendientes = FALSE WHERE id = ? AND negocio_id = ?`, [p.movimientoId, p.negocioId]);
}

async function sincronizarProductoExtra(p) {
  await conTimeout(
    ProductoExtra.findOneAndUpdate(
      { productoId: p.productoId, negocioId: p.negocioId },
      { productoId: p.productoId, negocioId: p.negocioId, campos: p.campos },
      { upsert: true }
    ).maxTimeMS(3000)
  );
}

// Cuenta creada con MongoDB caído: se usó la plantilla de respaldo. Aquí se completa con la plantilla real del giro.
async function sincronizarPlantilla(negocioId, p) {
  const plantilla =
    (await conTimeout(PlantillaGiro.findOne({ giro: p.giro }).maxTimeMS(3000))) ||
    (await conTimeout(PlantillaGiro.findOne({ giro: 'Otro' }).maxTimeMS(3000)));
  if (!plantilla) throw new Error('Plantilla no encontrada en MongoDB');

  const [cats] = await pool.query('SELECT LOWER(nombre) AS n, tipo FROM categorias WHERE negocio_id = ?', [negocioId]);
  const existentesCat = new Set(cats.map((c) => `${c.tipo}:${c.n}`));
  for (const c of plantilla.categorias || []) {
    if (!existentesCat.has(`${c.tipo}:${String(c.nombre).toLowerCase()}`)) {
      await pool.query('INSERT INTO categorias (id, negocio_id, nombre, tipo) VALUES (?, ?, ?, ?)', [randomUUID(), negocioId, c.nombre, c.tipo]);
    }
  }

  const [prods] = await pool.query('SELECT id, LOWER(nombre) AS n FROM productos WHERE negocio_id = ?', [negocioId]);
  const porNombre = new Map(prods.map((x) => [x.n, x.id]));
  for (const pr of plantilla.productos || []) {
    let id = porNombre.get(String(pr.nombre).toLowerCase());
    if (!id) {
      id = randomUUID();
      await pool.query(
        'INSERT INTO productos (id, negocio_id, nombre, unidad, costo, precio_venta, stock_actual, stock_minimo) VALUES (?, ?, ?, ?, 0, 0, 0, 0)',
        [id, negocioId, pr.nombre, pr.unidad || 'pieza']
      );
    }
    if (pr.campos && Object.keys(pr.campos).length) {
      await ProductoExtra.updateOne({ productoId: id, negocioId }, { $setOnInsert: { campos: pr.campos } }, { upsert: true }).maxTimeMS(3000);
    }
  }

  const mes = new Date().toISOString().slice(0, 7);
  const [pres] = await pool.query('SELECT id FROM presupuestos WHERE negocio_id = ? AND categoria_id IS NULL AND mes = ?', [negocioId, mes]);
  if (!pres[0] && plantilla.presupuestoSugerido) {
    await pool.query('INSERT INTO presupuestos (id, negocio_id, categoria_id, mes, monto) VALUES (?, ?, NULL, ?, ?)', [randomUUID(), negocioId, mes, plantilla.presupuestoSugerido]);
  }
}

async function procesarCola() {
  const [filas] = await pool.query('SELECT * FROM sync_pendientes ORDER BY creado_en LIMIT ?', [LOTE]);
  let hechos = 0;
  for (const f of filas) {
    const payload = f.payload ? JSON.parse(f.payload) : {};
    try {
      if (f.tipo === 'detalle') await sincronizarDetalle(payload);
      else if (f.tipo === 'producto_extra') await sincronizarProductoExtra(payload);
      else if (f.tipo === 'plantilla') await sincronizarPlantilla(f.negocio_id, payload);
      await pool.query('DELETE FROM sync_pendientes WHERE id = ?', [f.id]);
      hechos++;
    } catch (err) {
      await pool.query('UPDATE sync_pendientes SET intentos = intentos + 1 WHERE id = ?', [f.id]);
      console.warn(`Reintento ${f.tipo} (${f.referencia_id}) falló: ${err.message}`);
      if (!mongoDisponible()) break; // MongoDB volvió a caer: no seguir golpeando
    }
  }
  return hechos;
}

// Gastos/ingresos marcados como pendientes antes de existir la cola (o sin fila en ella): se sincroniza lo mínimo.
async function procesarMarcasHuerfanas() {
  let hechos = 0;
  for (const [tabla, tipo] of [['gastos', 'gasto'], ['ingresos', 'ingreso']]) {
    const [pendientes] = await pool.query(
      `SELECT t.id, t.negocio_id, t.concepto FROM ${tabla} t
       WHERE t.detalles_pendientes = TRUE
         AND NOT EXISTS (SELECT 1 FROM sync_pendientes s WHERE s.referencia_id = t.id AND s.tipo = 'detalle')
       LIMIT ?`,
      [LOTE]
    );
    for (const m of pendientes) {
      await sincronizarDetalle({ movimientoId: m.id, negocioId: m.negocio_id, tipo, observaciones: m.concepto || '', ticket: {} });
      hechos++;
    }
  }
  return hechos;
}

function iniciarReintentoMongo() {
  setInterval(async () => {
    if (!mongoDisponible()) return;
    try {
      const n = (await procesarCola()) + (await procesarMarcasHuerfanas());
      if (n > 0) console.log(`Reintento MongoDB: ${n} pendientes sincronizados.`);
    } catch (err) {
      console.error('Error en el reintento hacia MongoDB:', err.message);
    }
  }, INTERVALO_MS);
}

module.exports = { iniciarReintentoMongo, procesarCola };
