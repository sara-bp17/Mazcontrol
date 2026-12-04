const router = require('express').Router();
const { randomUUID } = require('crypto');
const pool = require('../config/tidb');
const auth = require('../middleware/auth');

// GET /api/categorias[?tipo=gasto|ingreso] -> Lista las categorías del negocio
router.get('/', auth, async (req, res) => {
  const { tipo } = req.query;
  if (tipo && !['gasto', 'ingreso'].includes(tipo)) {
    return res.status(400).json({ error: 'El tipo debe ser gasto o ingreso' });
  }
  try {
    const params = [req.usuario.negocioId];
    let sql = 'SELECT id, nombre, tipo FROM categorias WHERE negocio_id = ?';
    if (tipo) { sql += ' AND tipo = ?'; params.push(tipo); }
    sql += ' ORDER BY tipo, nombre';
    const [filas] = await pool.query(sql, params);
    res.json(filas);
  } catch (e) {
    console.error('Error al listar categorías:', e.message);
    res.status(500).json({ error: 'No se pudieron obtener las categorías' });
  }
});

async function existeDuplicada(negocioId, nombre, tipo, excluirId = null) {
  const params = [negocioId, nombre.toLowerCase(), tipo];
  let sql = 'SELECT id FROM categorias WHERE negocio_id = ? AND LOWER(nombre) = ? AND tipo = ?';
  if (excluirId) { sql += ' AND id <> ?'; params.push(excluirId); }
  const [f] = await pool.query(sql + ' LIMIT 1', params);
  return Boolean(f[0]);
}

// POST /api/categorias -> Crea una categoría nueva
router.post('/', auth, async (req, res) => {
  const nombre = String(req.body.nombre || '').trim();
  const { tipo } = req.body;

  if (!nombre || !['gasto', 'ingreso'].includes(tipo)) {
    return res.status(400).json({ error: 'Nombre y tipo (gasto o ingreso) son obligatorios' });
  }
  if (nombre.length > 80) return res.status(400).json({ error: 'El nombre es demasiado largo (máx. 80 caracteres)' });

  try {
    if (await existeDuplicada(req.usuario.negocioId, nombre, tipo)) {
      return res.status(409).json({ error: 'Ya existe una categoría con ese nombre y tipo' });
    }
    const id = randomUUID();
    await pool.query(
      'INSERT INTO categorias (id, negocio_id, nombre, tipo) VALUES (?, ?, ?, ?)',
      [id, req.usuario.negocioId, nombre, tipo]
    );
    res.status(201).json({ id, nombre, tipo });
  } catch (e) {
    console.error('Error al crear categoría:', e.message);
    res.status(500).json({ error: 'No se pudo crear la categoría' });
  }
});

// PUT /api/categorias/:id -> Renombra una categoría (el tipo no cambia si ya tiene movimientos)
router.put('/:id', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  const nombre = String(req.body.nombre || '').trim();
  if (!nombre) return res.status(400).json({ error: 'El nombre es obligatorio' });
  if (nombre.length > 80) return res.status(400).json({ error: 'El nombre es demasiado largo (máx. 80 caracteres)' });

  try {
    const [filas] = await pool.query('SELECT * FROM categorias WHERE id = ? AND negocio_id = ?', [req.params.id, negocioId]);
    const cat = filas[0];
    if (!cat) return res.status(404).json({ error: 'Categoría no encontrada' });

    const tipo = req.body.tipo || cat.tipo;
    if (!['gasto', 'ingreso'].includes(tipo)) return res.status(400).json({ error: 'El tipo debe ser gasto o ingreso' });

    if (tipo !== cat.tipo) {
      const [uso] = await pool.query(
        `SELECT (SELECT COUNT(*) FROM gastos WHERE categoria_id = ? AND negocio_id = ?)
              + (SELECT COUNT(*) FROM ingresos WHERE categoria_id = ? AND negocio_id = ?) AS n`,
        [cat.id, negocioId, cat.id, negocioId]
      );
      if (uso[0].n > 0) {
        return res.status(409).json({ error: 'No puedes cambiar el tipo: la categoría ya tiene movimientos' });
      }
    }
    if (await existeDuplicada(negocioId, nombre, tipo, cat.id)) {
      return res.status(409).json({ error: 'Ya existe una categoría con ese nombre y tipo' });
    }

    await pool.query('UPDATE categorias SET nombre = ?, tipo = ? WHERE id = ? AND negocio_id = ?', [nombre, tipo, cat.id, negocioId]);
    res.json({ id: cat.id, nombre, tipo });
  } catch (e) {
    console.error('Error al editar categoría:', e.message);
    res.status(500).json({ error: 'No se pudo editar la categoría' });
  }
});

// DELETE /api/categorias/:id -> Elimina una categoría que no esté en uso (para no romper movimientos existentes)
router.delete('/:id', auth, async (req, res) => {
  const negocioId = req.usuario.negocioId;
  try {
    const [filas] = await pool.query('SELECT id FROM categorias WHERE id = ? AND negocio_id = ?', [req.params.id, negocioId]);
    if (!filas[0]) return res.status(404).json({ error: 'Categoría no encontrada' });

    const [uso] = await pool.query(
      `SELECT (SELECT COUNT(*) FROM gastos WHERE categoria_id = ? AND negocio_id = ?)    AS gastos,
              (SELECT COUNT(*) FROM ingresos WHERE categoria_id = ? AND negocio_id = ?)  AS ingresos,
              (SELECT COUNT(*) FROM productos WHERE categoria_id = ? AND negocio_id = ? AND activo = TRUE) AS productos`,
      [req.params.id, negocioId, req.params.id, negocioId, req.params.id, negocioId]
    );
    const u = uso[0];
    if (u.gastos + u.ingresos + u.productos > 0) {
      return res.status(409).json({
        error: `No se puede eliminar: la categoría tiene ${u.gastos + u.ingresos} movimiento(s) y ${u.productos} producto(s) asociados`,
      });
    }

    await pool.query('DELETE FROM presupuestos WHERE categoria_id = ? AND negocio_id = ?', [req.params.id, negocioId]);
    await pool.query('DELETE FROM categorias WHERE id = ? AND negocio_id = ?', [req.params.id, negocioId]);
    res.json({ mensaje: 'Categoría eliminada' });
  } catch (e) {
    console.error('Error al eliminar categoría:', e.message);
    res.status(500).json({ error: 'No se pudo eliminar la categoría' });
  }
});

module.exports = router;
