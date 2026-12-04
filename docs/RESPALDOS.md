# Guía de respaldos y restauración — Mazcontrol

Mazcontrol guarda datos en **dos bases**:

| Base | Qué guarda | Importancia |
|------|-----------|-------------|
| **TiDB** (MySQL compatible) | negocios, usuarios, categorías, productos, gastos, ingresos, movimientos de inventario, presupuestos, cola de pendientes | **Crítica** (si cae no se puede operar) |
| **MongoDB Atlas** | detalles de movimientos (observaciones, foto/OCR del ticket), campos personalizados de productos, plantillas por giro | Complementaria (si cae la app sigue funcionando en modo degradado) |

> **Orden de restauración: primero TiDB, luego MongoDB.** Los detalles de Mongo apuntan a ids de movimientos y productos que viven en TiDB.

---

## Botón "Hacer respaldo" (Configuración)

Cada negocio puede descargar un archivo JSON con **sus propios datos** (categorías, productos, gastos, ingresos, movimientos, presupuestos y los detalles de Mongo si está disponible) desde Configuración → Respaldo, o con `GET /api/respaldo/exportar`. No incluye contraseñas ni datos de otros negocios. Es una copia para el dueño del negocio; **no sustituye** al respaldo completo de la base (GitHub Actions o scripts) y no tiene botón de restauración.

## Respaldo automático gratis con GitHub Actions (recomendado en Render gratuito)

El workflow `.github/workflows/respaldo-diario.yml` corre todos los días a las 09:00 UTC (3 a. m. México) en los servidores de GitHub, **sin depender de Render**. Crea el respaldo, lo **cifra con AES-256** y lo guarda 30 días como *artifact* (pestaña **Actions** del repositorio). Si algo falla, GitHub avisa por correo.

Secrets a crear en GitHub → Settings → Secrets and variables → Actions: `TIDB_HOST`, `TIDB_PORT`, `TIDB_USER`, `TIDB_PASSWORD`, `TIDB_DATABASE`, `MONGO_URI` (los mismos valores de `backend/.env`) y `BACKUP_PASSPHRASE` (una contraseña larga inventada por ti; **guárdala aparte: sin ella no se pueden abrir los respaldos**).

Descargar y abrir un respaldo (Actions → ejecución → Artifacts → descargar, descomprimir el zip):
```powershell
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in mazcontrol_FECHA.tar.gz.enc -out respaldo.tar.gz
tar -xzf respaldo.tar.gz     # crea la carpeta respaldo/ lista para: npm run restaurar -- <ruta>\respaldo --confirmar
```
Requisitos: Atlas debe permitir conexiones desde cualquier IP (0.0.0.0/0) y TiDB Cloud debe aceptar conexiones públicas. GitHub desactiva los workflows programados si el repositorio pasa 60 días sin actividad. En Render, con este método, pon `BACKUP_AUTO=false` (su disco gratuito es temporal).

## Respaldo automático diario (dentro del servidor, para el hosting)

Al arrancar, `npm start` activa un planificador interno (`src/services/respaldo.js`): revisa cada 15 min y, a partir de la hora configurada, hace **un respaldo al día** y borra los de más de 30 días. No depende de tu computadora ni de ningún cron externo. Si el servidor estaba apagado a esa hora, lo hace en cuanto vuelve a arrancar.

Variables opcionales en el entorno del hosting (todas tienen valor por defecto):

| Variable | Por defecto | Qué hace |
|----------|-------------|----------|
| `BACKUP_AUTO` | `true` | `false` desactiva el respaldo automático |
| `BACKUP_HORA` | `3` | Hora (0-23, **hora del servidor**, normalmente UTC) a partir de la cual se hace el respaldo |
| `BACKUP_DIR` | `<proyecto>/backups` | Carpeta de destino. **Debe ser un disco persistente** (ver abajo) |
| `BACKUP_DIAS` | `30` | Días que se conservan los respaldos |

> ⚠️ **Disco del hosting:** en Render, Railway, Heroku, Fly, etc. el disco normal se **borra en cada despliegue o reinicio**. Para que los respaldos sobrevivan hay que montar un *volumen/disco persistente* y apuntar `BACKUP_DIR` ahí (por ejemplo `/data/backups`). Aun así, una copia en el mismo proveedor no protege si pierdes la cuenta: descarga copias periódicas fuera de él.

---

## Opción A — Scripts del proyecto (no requieren instalar nada extra)

Desde la carpeta `backend/`:

```powershell
# Respaldo: crea backups/AAAA-MM-DD_HHMMSS/  con  tidb.sql  y  mongodb/*.json   (solo LEE las bases)
npm run respaldo

# Respaldo en una carpeta concreta
npm run respaldo -- D:\Respaldos\mazcontrol-hoy

# Restauración (BORRA y recrea las tablas del respaldo; exige --confirmar)
npm run restaurar -- ..\backups\2026-12-03_221511 --confirmar

# Solo una de las dos bases
npm run restaurar -- ..\backups\2026-12-03_221511 --confirmar --solo-tidb
npm run restaurar -- ..\backups\2026-12-03_221511 --confirmar --solo-mongo
```

Reglas:
- `restaurar` ejecuta **TiDB primero** y después MongoDB.
- La carpeta `backups/` está en `.gitignore` (contiene hashes de contraseñas y datos del negocio): **no se sube a git**. Guárdala en un lugar seguro y cífrala si la copias fuera de tu equipo.
- Recomendado: un respaldo diario y uno antes de cada migración (`npm run db:migrar`).

## Opción B — Herramientas oficiales (mysqldump / mongodump)

Requieren instalar *MySQL Client Tools* y *MongoDB Database Tools*. Las credenciales están en `backend/.env`.

**TiDB — respaldo lógico `.sql`**
```powershell
mysqldump --host=$env:TIDB_HOST --port=$env:TIDB_PORT --user=$env:TIDB_USER -p `
  --ssl-mode=VERIFY_IDENTITY --single-transaction --set-gtid-purged=OFF `
  $env:TIDB_DATABASE > mazcontrol_tidb.sql
```
**TiDB — restauración**
```powershell
mysql --host=$env:TIDB_HOST --port=$env:TIDB_PORT --user=$env:TIDB_USER -p `
  --ssl-mode=VERIFY_IDENTITY $env:TIDB_DATABASE < mazcontrol_tidb.sql
```

**MongoDB — respaldo (`mongodump`) o exportación JSON (`mongoexport`)**
```powershell
mongodump --uri="$env:MONGO_URI" --out=respaldo_mongo
mongoexport --uri="$env:MONGO_URI" --collection=detallemovimientos --out=detallemovimientos.json
mongoexport --uri="$env:MONGO_URI" --collection=productoextras     --out=productoextras.json
mongoexport --uri="$env:MONGO_URI" --collection=plantillagiros     --out=plantillagiros.json
```
**MongoDB — restauración** (después de TiDB)
```powershell
mongorestore --uri="$env:MONGO_URI" respaldo_mongo
```

## Después de restaurar
1. Verifica con `GET /api/salud` que ambas bases digan `ok`.
2. Si MongoDB se restauró desde un respaldo más viejo que TiDB, los detalles de los movimientos recientes quedarán sin foto/observaciones; la app lo muestra como "Detalles no disponibles por el momento" sin romper nada.
3. Las plantillas por giro se pueden recargar en cualquier momento con `npm run plantillas`.
