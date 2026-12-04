const router = require('express').Router();
const { randomUUID } = require('crypto');
const pool = require('../config/tidb');
const auth = require('../middleware/auth');
const ProductoExtra = require('../models/ProductoExtra');
const { mongoDisponible, conTimeout } = require('../services/mongoSeguro');
const { guardarProductoExtra } = require('../services/detalles');
const { validarCategoria, numeroNoNegativo, fechaValida } = require('../services/validaciones');
const { normalizarUnidad, UNIDADES } = require('../config/giros');
const { consumoPromedio30Dias, diasStockRestantes, consultarMovimientos } = require('../services/inventario');

const hoy = () => new Date().toISOString().slice(0, 10);

// Valida los campos numéricos (no negativos) y la unidad. Devuelve un mensaje de error o null.
function validarCampos({ costo, precio_venta, stock_actual, stock_minimo }) {
  const numeros = { costo, precio_venta, stock_actual, stock_minimo };
  for (const [nombre, valor] of Object.entries(numeros)) {
    if (valor !== undefined && valor !== null && !numeroNoNegativo(valor)) {
      return `${nombre} no puede ser negativo ni inválido`;
    }
  }
  return null;
}

// Listar productos activos del negocio + campos personalizados (MongoDB) + consumo real de 30 días
router.get('/', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  try {
    const [filas] = await pool.query(
      `SELECT p.*, c.nombre AS categoria FROM productos p
       LEFT JOIN categorias c ON c.id = p.categoria_id
       WHERE p.negocio_id = ? AND p.activo = TRUE ORDER BY p.nombre ASC`,
      [negocioId]
    );

    // Campos extra (ProductoExtra) de MongoDB; si no está disponible se responden los básicos
    let extras = new Map();
    let camposDisponibles = true;
    try {
      if (!mongoDisponible()) throw new Error('MongoDB desconectado');
      const docs = await conTimeout(
        ProductoExtra.find({ negocioId, productoId: { $in: filas.map((p) => p.id) } }).lean().maxTimeMS(3000)
      );
      extras = new Map(docs.map((d) => [d.productoId, d.campos || {}]));
    } catch (errMongo) {
      camposDisponibles = false;
    }

    const consumo = await consumoPromedio30Dias(negocioId);

    res.json(
      filas.map((p) => {
        const consumoDiario = consumo.get(p.id) || 0;
        return {
          ...p,
          unidad: normalizarUnidad(p.unidad) || p.unidad,
          campos: camposDisponibles ? extras.get(p.id) || {} : 'no disponibles por ahora',
          camposDisponibles,
          consumo_promedio_diario_30d: Number(consumoDiario.toFixed(3)),
          dias_stock_restantes: diasStockRestantes(p.stock_actual, consumoDiario),
        };
      })
    );
  } catch (e) {
    console.error('Error al listar productos:', e.message);
    res.status(500).json({ error: 'No se pudieron obtener los productos' });
  }
});

// Historial de movimientos de inventario de un producto
router.get('/:id/movimientos', auth, async (req, res) => {
  try {
    const [p] = await pool.query('SELECT id FROM productos WHERE id = ? AND negocio_id = ?', [req.params.id, req.usuario.negocioId]);
    if (!p[0]) return res.status(404).json({ error: 'Producto no encontrado' });
    const { tipo, desde, hasta, limite } = req.query;
    res.json(await consultarMovimientos(req.usuario.negocioId, { productoId: req.params.id, tipo, desde, hasta, limite }));
  } catch (e) {
    console.error('Error al listar movimientos del producto:', e.message);
    res.status(500).json({ error: 'No se pudo obtener el historial del producto' });
  }
});

// Crear un producto
router.post('/', auth, async (req, res) => {
  const { nombre: nombreCrudo, unidad = 'pieza', categoriaId = null, campos } = req.body;
  const { costo = 0, precio_venta = 0, stock_actual = 0, stock_minimo = 0 } = req.body;
  const nombre = String(nombreCrudo || '').trim();
  const negocioId = req.usuario.negocioId;

  if (!nombre) return res.status(400).json({ error: 'El nombre del producto es obligatorio' });
  const unidadNorm = normalizarUnidad(unidad);
  if (!unidadNorm) return res.status(400).json({ error: `La unidad debe ser una de: ${UNIDADES.join(', ')}` });
  const errNum = validarCampos({ costo, precio_venta, stock_actual, stock_minimo });
  if (errNum) return res.status(400).json({ error: errNum });

  let conn;
  try {
    const errCat = await validarCategoria(categoriaId, negocioId);
    if (errCat) return res.status(400).json({ error: errCat });

    const id = randomUUID();
    conn = await pool.getConnection();
    await conn.beginTransaction();
    await conn.query(
      `INSERT INTO productos
       (id, negocio_id, categoria_id, nombre, unidad, costo, precio_venta, stock_actual, stock_minimo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, negocioId, categoriaId, nombre, unidadNorm, costo, precio_venta, stock_actual, stock_minimo]
    );
    if (Number(stock_actual) > 0) {
      await conn.query(
        `INSERT INTO movimientos_inventario (id, negocio_id, producto_id, tipo, cantidad, fecha, motivo, nota)
         VALUES (?, ?, ?, 'entrada', ?, ?, 'ajuste', 'Stock inicial')`,
        [randomUUID(), negocioId, id, stock_actual, hoy()]
      );
    }
    await conn.commit();

    const extraGuardado = await guardarProductoExtra({ productoId: id, negocioId, campos });
    res.status(201).json({ id, mensaje: 'Producto creado', camposPendientes: !extraGuardado });
  } catch (e) {
    if (conn) await conn.rollback();
    console.error('Error al crear producto:', e.message);
    res.status(500).json({ error: 'No se pudo crear el producto' });
  } finally {
    if (conn) conn.release();
  }
});

// Editar un producto (si cambia el stock se registra un ajuste en el historial)
router.put('/:id', auth, async (req, res) => {
  const { unidad, costo, precio_venta, stock_actual, stock_minimo, categoriaId, campos } = req.body;
  const nombre = String(req.body.nombre || '').trim();
  const negocioId = req.usuario.negocioId;

  if (!nombre) return res.status(400).json({ error: 'El nombre del producto es obligatorio' });
  let unidadNorm = null;
  if (unidad !== undefined && unidad !== null && unidad !== '') {
    unidadNorm = normalizarUnidad(unidad);
    if (!unidadNorm) return res.status(400).json({ error: `La unidad debe ser una de: ${UNIDADES.join(', ')}` });
  }
  const errNum = validarCampos({ costo, precio_venta, stock_actual, stock_minimo });
  if (errNum) return res.status(400).json({ error: errNum });

  let conn;
  try {
    const errCat = await validarCategoria(categoriaId, negocioId);
    if (errCat) return res.status(400).json({ error: errCat });

    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [actual] = await conn.query('SELECT stock_actual FROM productos WHERE id = ? AND negocio_id = ? FOR UPDATE', [req.params.id, negocioId]);
    if (!actual[0]) {
      await conn.rollback();
      return res.status(404).json({ error: 'Producto no encontrado' });
    }

    // COALESCE conserva el valor actual cuando el campo no viene en la petición
    await conn.query(
      `UPDATE productos
       SET nombre = ?, unidad = COALESCE(?, unidad), costo = COALESCE(?, costo),
           precio_venta = COALESCE(?, precio_venta), stock_actual = COALESCE(?, stock_actual),
           stock_minimo = COALESCE(?, stock_minimo), categoria_id = COALESCE(?, categoria_id)
       WHERE id = ? AND negocio_id = ?`,
      [nombre, unidadNorm, costo ?? null, precio_venta ?? null, stock_actual ?? null, stock_minimo ?? null, categoriaId ?? null, req.params.id, negocioId]
    );

    if (stock_actual !== undefined && stock_actual !== null) {
      const diferencia = Number(stock_actual) - Number(actual[0].stock_actual);
      if (diferencia !== 0) {
        await conn.query(
          `INSERT INTO movimientos_inventario (id, negocio_id, producto_id, tipo, cantidad, fecha, motivo, nota)
           VALUES (?, ?, ?, ?, ?, ?, 'ajuste', 'Ajuste manual al editar el producto')`,
          [randomUUID(), negocioId, req.params.id, diferencia > 0 ? 'entrada' : 'salida', Math.abs(diferencia), hoy()]
        );
      }
    }
    await conn.commit();

    const extraGuardado = await guardarProductoExtra({ productoId: req.params.id, negocioId, campos });
    res.json({ mensaje: 'Producto actualizado', camposPendientes: !extraGuardado });
  } catch (e) {
    if (conn) await conn.rollback();
    console.error('Error al actualizar producto:', e.message);
    res.status(500).json({ error: 'No se pudo actualizar el producto' });
  } finally {
    if (conn) conn.release();
  }
});

// Ajuste de stock o merma sin fingir una venta.
// body: { tipo: 'merma' | 'ajuste', cantidad, nota?, fecha? }
//  - merma: cantidad > 0, siempre resta.
//  - ajuste: cantidad positiva suma, negativa resta.
router.post('/:id/ajuste', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  const { tipo, nota, fecha } = req.body;
  const cantidad = Number(req.body.cantidad);

  if (!['merma', 'ajuste'].includes(tipo)) return res.status(400).json({ error: 'El tipo debe ser "merma" o "ajuste"' });
  if (!Number.isFinite(cantidad) || cantidad === 0) return res.status(400).json({ error: 'La cantidad debe ser distinta de 0' });
  if (tipo === 'merma' && cantidad < 0) return res.status(400).json({ error: 'En una merma la cantidad debe ser mayor a 0' });
  if (fecha && !fechaValida(fecha)) return res.status(400).json({ error: 'La fecha debe tener formato AAAA-MM-DD' });

  const delta = tipo === 'merma' ? -cantidad : cantidad;
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [p] = await conn.query('SELECT stock_actual FROM productos WHERE id = ? AND negocio_id = ? AND activo = TRUE FOR UPDATE', [req.params.id, negocioId]);
    if (!p[0]) {
      await conn.rollback();
      return res.status(404).json({ error: 'Producto no encontrado' });
    }
    if (Number(p[0].stock_actual) + delta < 0) {
      await conn.rollback();
      return res.status(400).json({ error: 'Stock insuficiente para ese ajuste' });
    }

    await conn.query('UPDATE productos SET stock_actual = stock_actual + ? WHERE id = ? AND negocio_id = ?', [delta, req.params.id, negocioId]);
    await conn.query(
      `INSERT INTO movimientos_inventario (id, negocio_id, producto_id, tipo, cantidad, fecha, motivo, nota)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [randomUUID(), negocioId, req.params.id, delta > 0 ? 'entrada' : 'salida', Math.abs(delta), fecha || hoy(), tipo, nota ? String(nota).slice(0, 200) : null]
    );
    await conn.commit();
    res.status(201).json({ mensaje: tipo === 'merma' ? 'Merma registrada' : 'Ajuste registrado', stock_actual: Number(p[0].stock_actual) + delta });
  } catch (e) {
    if (conn) await conn.rollback();
    console.error('Error en ajuste de stock:', e.message);
    res.status(500).json({ error: 'La transacción no se completó. No se registró ningún cambio.' });
  } finally {
    if (conn) conn.release();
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
