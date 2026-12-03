// Crea la tabla de códigos de recuperación de cuenta en TiDB.
// Uso (desde /backend):  node scripts/crear_tabla_recuperacion.js
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const pool = require('../src/config/tidb');

(async () => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS recuperacion_codigos (
        id          VARCHAR(36)  NOT NULL PRIMARY KEY,
        correo      VARCHAR(255) NOT NULL,
        codigo_hash CHAR(64)     NOT NULL,
        intentos    INT          NOT NULL DEFAULT 0,
        usado       TINYINT(1)   NOT NULL DEFAULT 0,
        creado_en   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
        expira_en   DATETIME     NOT NULL,
        INDEX idx_recuperacion_correo (correo, creado_en)
      )
    `);
    console.log('Tabla recuperacion_codigos lista.');
  } catch (e) {
    console.error('No se pudo crear la tabla:', e.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
