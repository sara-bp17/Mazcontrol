const router = require('express').Router();
const { randomUUID } = require('crypto');
const pool = require('../config/tidb');
const auth = require('../middleware/auth');

// GET /api/categorias -> Lista las categorías del negocio
router.get('/', auth, async (req, res) => {
  try {
    const [filas] = await pool.query(
      'SELECT id, nombre, tipo FROM categorias WHERE negocio_id = ? ORDER BY tipo, nombre',
      [req.usuario.negocioId]
    );
    res.json(filas);
  } catch (e) {
    console.error('Error al listar categorías:', e.message);
    res.status(500).json({ error: 'No se pudieron obtener las categorías' });
  }
});

// POST /api/categorias -> Crea una categoría nueva
router.post('/', auth, async (req, res) => {
  const { nombre, tipo } = req.body;

  if (!nombre || !['gasto', 'ingreso'].includes(tipo)) {
    return res.status(400).json({ error: 'Nombre y tipo (gasto o ingreso) son obligatorios' });
  }

  try {
    const id = randomUUID();
    await pool.query(
      'INSERT INTO categorias (id, negocio_id, nombre, tipo) VALUES (?, ?, ?, ?)',
      [id, req.usuario.negocioId, nombre.trim(), tipo]
    );
    res.status(201).json({ id, nombre: nombre.trim(), tipo });
  } catch (e) {
    console.error('Error al crear categoría:', e.message);
    res.status(500).json({ error: 'No se pudo crear la categoría' });
  }
});

module.exports = router;