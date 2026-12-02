require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./config/tidb');
const path = require('path');
const { conectarMongo, mongoose } = require('./config/mongodb');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../../frontend')));

app.get('/api/salud', async (req, res) => {
  const estado = { tidb: 'caida', mongodb: 'caida' };
  try {
    await pool.query('SELECT 1');
    estado.tidb = 'ok';
  } catch (e) {}
  estado.mongodb = mongoose.connection.readyState === 1 ? 'ok' : 'caida';
  res.json(estado);
});

app.use('/api/tickets', require('./routes/tickets'));
app.use('/api/productos', require('./routes/productos'));

app.use('/api/tickets', require('./routes/tickets'));

//conectarMongo().catch(() => console.log('MongoDB no disponible'));
conectarMongo().catch((err) => console.log('Error MongoDB:', err.message));
const PORT = process.env.PORT || 3000;
app.use('/api/auth', require('./routes/auth'));
app.use('/api/categorias', require('./routes/categorias'));
app.use('/api/gastos', require('./routes/gastos'));
app.use('/api/ingresos', require('./routes/ingresos'));
app.use('/api/movimientos', require('./routes/movimientos'));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/categorias', require('./routes/categorias'));
app.use('/api/gastos', require('./routes/gastos'));
app.use('/api/ingresos', require('./routes/ingresos'));
app.use('/api/movimientos', require('./routes/movimientos'));
const { iniciarReintentoMongo } = require('./services/reintentoMongo');
iniciarReintentoMongo();
app.listen(PORT, () => {
  console.log('Servidor en http://localhost:' + PORT);
  
});