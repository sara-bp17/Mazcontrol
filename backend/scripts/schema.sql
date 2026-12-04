-- =====================================================================
-- Esquema oficial de Mazcontrol en TiDB (MySQL compatible)
-- Es idempotente: se puede ejecutar varias veces (CREATE TABLE IF NOT EXISTS).
-- Aplicar con:  npm run db:migrar     (desde /backend)
-- Los cambios sobre una base ya existente (columnas nuevas) los hace
-- scripts/migrar_esquema.js después de este archivo.
-- =====================================================================

CREATE TABLE IF NOT EXISTS negocios (
  id         CHAR(36)     NOT NULL PRIMARY KEY,
  nombre     VARCHAR(120) NOT NULL,
  giro       VARCHAR(60)  NOT NULL,
  creado_en  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS usuarios (
  id              CHAR(36)     NOT NULL PRIMARY KEY,
  negocio_id      CHAR(36)     NOT NULL,
  nombre          VARCHAR(120) NOT NULL,
  correo          VARCHAR(150) NOT NULL,
  contrasena_hash VARCHAR(255) NOT NULL,
  creado_en       TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY correo (correo),
  KEY negocio_id (negocio_id)
);

CREATE TABLE IF NOT EXISTS categorias (
  id         CHAR(36)    NOT NULL PRIMARY KEY,
  negocio_id CHAR(36)    NOT NULL,
  nombre     VARCHAR(80) NOT NULL,
  tipo       ENUM('gasto','ingreso') NOT NULL,
  KEY negocio_id (negocio_id)
);

CREATE TABLE IF NOT EXISTS productos (
  id           CHAR(36)      NOT NULL PRIMARY KEY,
  negocio_id   CHAR(36)      NOT NULL,
  categoria_id CHAR(36)      DEFAULT NULL,
  nombre       VARCHAR(150)  NOT NULL,
  unidad       VARCHAR(20)   NOT NULL DEFAULT 'pieza',   -- pieza | caja | kilo | metro | litro
  costo        DECIMAL(12,2) NOT NULL DEFAULT 0,
  precio_venta DECIMAL(12,2) NOT NULL DEFAULT 0,
  stock_actual DECIMAL(12,3) NOT NULL DEFAULT 0,
  stock_minimo DECIMAL(12,3) NOT NULL DEFAULT 0,
  activo       TINYINT(1)    NOT NULL DEFAULT 1,
  KEY negocio_id (negocio_id)
);

CREATE TABLE IF NOT EXISTS gastos (
  id                  CHAR(36)      NOT NULL PRIMARY KEY,
  negocio_id          CHAR(36)      NOT NULL,
  categoria_id        CHAR(36)      DEFAULT NULL,
  monto               DECIMAL(12,2) NOT NULL,
  fecha               DATE          NOT NULL,
  concepto            VARCHAR(200)  DEFAULT NULL,
  detalles_pendientes TINYINT(1)    NOT NULL DEFAULT 0,   -- 1 = falta guardar el detalle en MongoDB
  creado_en           TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  KEY negocio_id (negocio_id, fecha)
);

CREATE TABLE IF NOT EXISTS ingresos (
  id                  CHAR(36)      NOT NULL PRIMARY KEY,
  negocio_id          CHAR(36)      NOT NULL,
  categoria_id        CHAR(36)      DEFAULT NULL,
  monto               DECIMAL(12,2) NOT NULL,
  fecha               DATE          NOT NULL,
  concepto            VARCHAR(200)  DEFAULT NULL,
  detalles_pendientes TINYINT(1)    NOT NULL DEFAULT 0,
  creado_en           TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
  KEY negocio_id (negocio_id, fecha)
);

CREATE TABLE IF NOT EXISTS movimientos_inventario (
  id          CHAR(36)      NOT NULL PRIMARY KEY,
  negocio_id  CHAR(36)      NOT NULL,
  producto_id CHAR(36)      NOT NULL,
  tipo        ENUM('entrada','salida') NOT NULL,
  cantidad    DECIMAL(12,3) NOT NULL,
  fecha       DATE          NOT NULL,
  gasto_id    CHAR(36)      DEFAULT NULL,   -- compra que originó la entrada
  ingreso_id  CHAR(36)      DEFAULT NULL,   -- venta que originó la salida
  motivo      VARCHAR(30)   DEFAULT NULL,   -- compra | venta | ajuste | merma
  nota        VARCHAR(200)  DEFAULT NULL,
  KEY negocio_id (negocio_id, producto_id)
);

-- Presupuesto mensual: categoria_id NULL = presupuesto general del negocio para ese mes.
CREATE TABLE IF NOT EXISTS presupuestos (
  id           CHAR(36)      NOT NULL PRIMARY KEY,
  negocio_id   CHAR(36)      NOT NULL,
  categoria_id CHAR(36)      DEFAULT NULL,
  mes          CHAR(7)       NOT NULL,       -- AAAA-MM
  monto        DECIMAL(12,2) NOT NULL,
  UNIQUE KEY negocio_id (negocio_id, categoria_id, mes)
);

CREATE TABLE IF NOT EXISTS recuperacion_codigos (
  id          VARCHAR(36)  NOT NULL PRIMARY KEY,
  correo      VARCHAR(255) NOT NULL,
  codigo_hash CHAR(64)     NOT NULL,
  intentos    INT          NOT NULL DEFAULT 0,
  usado       TINYINT(1)   NOT NULL DEFAULT 0,
  creado_en   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expira_en   DATETIME     NOT NULL,
  KEY idx_recuperacion_correo (correo, creado_en)
);

-- Cola de trabajos pendientes hacia MongoDB (detalles de movimientos, campos extra de productos, plantillas).
-- El job de reintento (services/reintentoMongo.js) la vacía cuando MongoDB vuelve.
CREATE TABLE IF NOT EXISTS sync_pendientes (
  id            CHAR(36)    NOT NULL PRIMARY KEY,
  negocio_id    CHAR(36)    NOT NULL,
  tipo          VARCHAR(30) NOT NULL,        -- detalle | producto_extra | plantilla
  referencia_id CHAR(36)    DEFAULT NULL,    -- id del gasto / ingreso / producto / negocio
  payload       LONGTEXT    DEFAULT NULL,    -- JSON con lo que falta guardar
  intentos      INT         NOT NULL DEFAULT 0,
  creado_en     TIMESTAMP   DEFAULT CURRENT_TIMESTAMP,
  KEY idx_sync_tipo (tipo, creado_en)
);
