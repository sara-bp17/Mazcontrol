// Aplica scripts/schema.sql y los cambios necesarios sobre una base ya existente.
// Solo AGREGA (tablas, columnas, índices); nunca borra datos.
// Uso (desde /backend):  npm run db:migrar
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const fs = require('fs');
const path = require('path');
const pool = require('../src/config/tidb');

async function columna(tabla, nombre) {
  const [f] = await pool.query(
    'SELECT COLUMN_NAME, IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [tabla, nombre]
  );
  return f[0] || null;
}

async function indice(tabla, nombre) {
  const [f] = await pool.query(
    'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1',
    [tabla, nombre]
  );
  return f.length > 0;
}

(async () => {
  try {
    // 1. Tablas base (IF NOT EXISTS)
    const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    const sentencias = sql
      .split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')
      .split(';').map((s) => s.trim()).filter(Boolean);
    for (const s of sentencias) await pool.query(s);
    console.log(`Tablas verificadas (${sentencias.length} sentencias).`);

    // 2. Columnas nuevas en bases creadas antes de este esquema
    if (!(await columna('movimientos_inventario', 'motivo'))) {
      await pool.query("ALTER TABLE movimientos_inventario ADD COLUMN motivo VARCHAR(30) DEFAULT NULL");
      console.log('+ movimientos_inventario.motivo');
    }
    if (!(await columna('movimientos_inventario', 'nota'))) {
      await pool.query("ALTER TABLE movimientos_inventario ADD COLUMN nota VARCHAR(200) DEFAULT NULL");
      console.log('+ movimientos_inventario.nota');
    }
    const catPres = await columna('presupuestos', 'categoria_id');
    if (catPres && catPres.IS_NULLABLE === 'NO') {
      await pool.query('ALTER TABLE presupuestos MODIFY categoria_id CHAR(36) DEFAULT NULL');
      console.log('~ presupuestos.categoria_id ahora acepta NULL (presupuesto general)');
    }

    // 3. Índices útiles para historial, inventario y alertas
    const indices = [
      ['movimientos_inventario', 'idx_mov_inv_fecha', 'negocio_id, fecha'],
      ['movimientos_inventario', 'idx_mov_inv_gasto', 'gasto_id'],
      ['movimientos_inventario', 'idx_mov_inv_ingreso', 'ingreso_id'],
      ['gastos', 'idx_gastos_categoria', 'categoria_id'],
      ['ingresos', 'idx_ingresos_categoria', 'categoria_id'],
    ];
    for (const [tabla, nombre, cols] of indices) {
      if (!(await indice(tabla, nombre))) {
        await pool.query(`CREATE INDEX ${nombre} ON ${tabla} (${cols})`);
        console.log(`+ índice ${nombre}`);
      }
    }
    console.log('Migración completa.');
  } catch (e) {
    console.error('Error en la migración:', e.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
