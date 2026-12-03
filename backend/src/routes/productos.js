const router = require('express').Router();
const { randomUUID } = require('crypto');
const pool = require('../config/tidb');
const auth = require('../middleware/auth');
const { mongoose } = require('../config/mongodb');
const ProductoExtra = require('../models/ProductoExtra');

// Listar productos activos del negocio
router.get('/', auth, async (req, res) => {
  try {
    const [filas] = await pool.query(
      'SELECT * FROM productos WHERE negocio_id = ? AND activo = TRUE ORDER BY nombre ASC',
      [req.usuario.negocioId]
    );
    res.json(filas);
  } catch (e) {
    res.status(500).json({ error: 'No se pudieron obtener los productos' });
  }
});

// Crear un producto
router.post('/', auth, async (req, res) => {
  const {
    nombre,
    unidad = 'pieza',
    costo = 0,
    precio_venta = 0,
    stock_actual = 0,
    stock_minimo = 0,
    categoriaId = null,
    campos,
  } = req.body;

  if (!nombre) {
    return res.status(400).json({ error: 'El nombre del producto es obligatorio' });
  }

  try {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO productos 
       (id, negocio_id, categoria_id, nombre, unidad, costo, precio_venta, stock_actual, stock_minimo) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, req.usuario.negocioId, categoriaId, nombre, unidad, costo, precio_venta, stock_actual, stock_minimo]
    );

    if (campos && typeof campos === 'object' && mongoose.connection.readyState === 1) {
      try {
        await ProductoExtra.findOneAndUpdate(
          { productoId: id, negocioId: req.usuario.negocioId },
          { productoId: id, negocioId: req.usuario.negocioId, campos },
          { upsert: true, new: true }
        );
      } catch (errMongo) {
        console.warn('No se pudieron guardar los campos extra en MongoDB:', errMongo.message);
      }
    }

    res.status(201).json({ id, mensaje: 'Producto creado' });
  } catch (e) {
    res.status(500).json({ error: 'No se pudo crear el producto' });
  }
});

// Editar un producto
router.put('/:id', auth, async (req, res) => {
  const { nombre, unidad, costo, precio_venta, stock_actual, stock_minimo, categoriaId, campos } = req.body;

  if (!nombre) {
    return res.status(400).json({ error: 'El nombre del producto es obligatorio' });
  }

  try {
    // COALESCE conserva el valor actual cuando el campo no viene en la petición
    const [resultado] = await pool.query(
      `UPDATE productos
       SET nombre = ?, unidad = COALESCE(?, unidad), costo = COALESCE(?, costo),
           precio_venta = COALESCE(?, precio_venta), stock_actual = COALESCE(?, stock_actual),
           stock_minimo = COALESCE(?, stock_minimo), categoria_id = COALESCE(?, categoria_id)
       WHERE id = ? AND negocio_id = ?`,
      [
        nombre,
        unidad ?? null,
        costo ?? null,
        precio_venta ?? null,
        stock_actual ?? null,
        stock_minimo ?? null,
        categoriaId ?? null,
        req.params.id,
        req.usuario.negocioId
      ]
    );

    if (resultado.affectedRows === 0) {
      return res.status(404).json({ error: 'Producto no encontrado' });
    }

    if (campos && typeof campos === 'object' && mongoose.connection.readyState === 1) {
      try {
        await ProductoExtra.findOneAndUpdate(
          { productoId: req.params.id, negocioId: req.usuario.negocioId },
          { productoId: req.params.id, negocioId: req.usuario.negocioId, campos },
          { upsert: true, new: true }
        );
      } catch (errMongo) {
        console.warn('No se pudieron actualizar los campos extra en MongoDB:', errMongo.message);
      }
    }

    res.json({ mensaje: 'Producto actualizado' });
  } catch (e) {
    console.error('Error al actualizar producto:', e);
    res.status(500).json({ error: 'No se pudo actualizar el producto' });
  }
});

// Desactivar un producto (borrado lógico)
router.delete('/:id', auth, async (req, res) => {
  try {
    const [resultado] = await pool.query(
      'UPDATE productos SET activo = FALSE WHERE id = ? AND negocio_id = ?',
      [req.params.id, req.usuario.negocioId]
    );

    if (resultado.affectedRows === 0) {
      return res.status(404).json({ error: 'Producto no encontrado' });
    }
    res.json({ mensaje: 'Producto desactivado' });
  } catch (e) {
    res.status(500).json({ error: 'No se pudo desactivar el producto' });
  }
});

module.exports = router;