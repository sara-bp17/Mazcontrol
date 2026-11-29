require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./config/tidb');
const { conectarMongo, mongoose } = require('./config/mongodb');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/salud', async (req, res) => {
  const estado = { tidb: 'caida', mongodb: 'caida' };
  try {
    await pool.query('SELECT 1');
    estado.tidb = 'ok';
  } catch (e) {}
  estado.mongodb = mongoose.connection.readyState === 1 ? 'ok' : 'caida';
  res.json(estado);
});

//conectarMongo().catch(() => console.log('MongoDB no disponible'));
conectarMongo().catch((err) => console.log('Error MongoDB:', err.message));
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Servidor en http://localhost:' + PORT);
});