require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const pool = require('./config/tidb');
const { mantenerConexionMongo, mongoose } = require('./config/mongodb');
const { iniciarReintentoMongo } = require('./services/reintentoMongo');
const { iniciarRespaldoAutomatico } = require('./services/respaldo');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../../frontend')));

// Entrar a http://localhost:PORT/ lleva a la aplicación (antes daba 404)
app.get('/', (req, res) => res.redirect('/index.html'));

app.get('/api/salud', async (req, res) => {
  const estado = { tidb: 'caida', mongodb: 'caida' };
  try {
    await pool.query('SELECT 1');
    estado.tidb = 'ok';
  } catch (e) {}
  estado.mongodb = mongoose.connection.readyState === 1 ? 'ok' : 'caida';
  res.json(estado);
});

// Si TiDB está caído, todo lo demás responde 503 de inmediato (sin esperar timeouts); el frontend usa su caché de lectura.
app.use('/api', (req, res, next) => {
  if (!pool.tidbCaida()) return next();
  res.status(503).json({ error: 'Sin conexión con la base de datos', tidbCaida: true });
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/categorias', require('./routes/categorias'));
app.use('/api/gastos', require('./routes/gastos'));
app.use('/api/ingresos', require('./routes/ingresos'));
app.use('/api/movimientos', require('./routes/movimientos'));
app.use('/api/productos', require('./routes/productos'));
app.use('/api/inventario', require('./routes/inventario'));
app.use('/api/presupuestos', require('./routes/presupuestos'));
app.use('/api/alertas', require('./routes/alertas'));
app.use('/api/reportes', require('./routes/reportes'));
app.use('/api/tickets', require('./routes/tickets'));
app.use('/api/respaldo', require('./routes/respaldo'));

// Cualquier ruta /api inexistente responde JSON (no HTML)
app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));

// Errores no controlados (por ejemplo JSON mal formado) siempre como JSON
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'El cuerpo de la petición no es un JSON válido' });
  console.error('Error no controlado:', err.message);
  res.status(500).json({ error: 'Error interno del servidor' });
});

mantenerConexionMongo();
pool.comprobarTidb();
setInterval(() => pool.comprobarTidb(), 10 * 1000).unref();
iniciarReintentoMongo();
iniciarRespaldoAutomatico();

app.listen(PORT, () => {
  console.log('Servidor en http://localhost:' + PORT);
});
