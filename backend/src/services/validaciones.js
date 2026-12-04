const pool = require('../config/tidb');

const REGEX_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const REGEX_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const REGEX_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

function correoValido(correo) {
  return typeof correo === 'string' && correo.length <= 150 && REGEX_CORREO.test(correo);
}

function fechaValida(fecha) {
  if (typeof fecha !== 'string' || !REGEX_FECHA.test(fecha)) return false;
  const d = new Date(`${fecha}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === fecha;
}

function numeroNoNegativo(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0;
}

// Verifica que la categoría exista, sea del negocio y (si se pide) del tipo correcto.
// Devuelve null si es válida o un mensaje de error si no.
async function validarCategoria(categoriaId, negocioId, tipo, db = pool) {
  if (categoriaId === undefined || categoriaId === null || categoriaId === '') return null;
  const [f] = await db.query('SELECT tipo FROM categorias WHERE id = ? AND negocio_id = ?', [categoriaId, negocioId]);
  if (!f[0]) return 'La categoría no existe o no pertenece a tu negocio';
  if (tipo && f[0].tipo !== tipo) return `La categoría debe ser de tipo ${tipo}`;
  return null;
}

module.exports = { correoValido, fechaValida, numeroNoNegativo, validarCategoria, REGEX_MES };
