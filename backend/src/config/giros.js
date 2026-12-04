// Lista ÚNICA de giros y unidades del proyecto (backend, plantillas y frontend la consumen de aquí).
const GIROS = [
  'Papelería',
  'Ferretería',
  'Carnicería',
  'Cafetería',
  'Taller mecánico',
  'Estética',
  'Otro',
];

// Unidades oficiales del documento. Los valores antiguos se normalizan a estas.
const UNIDADES = ['pieza', 'caja', 'kilo', 'metro', 'litro'];
const ALIAS_UNIDADES = {
  kg: 'kilo',
  kgs: 'kilo',
  kilos: 'kilo',
  kilogramo: 'kilo',
  piezas: 'pieza',
  pza: 'pieza',
  pz: 'pieza',
  cajas: 'caja',
  metros: 'metro',
  mt: 'metro',
  mts: 'metro',
  litros: 'litro',
  lt: 'litro',
  lts: 'litro',
  l: 'litro',
};

function normalizarUnidad(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  const u = String(valor).trim().toLowerCase();
  const normal = ALIAS_UNIDADES[u] || u;
  return UNIDADES.includes(normal) ? normal : undefined; // undefined = inválida
}

module.exports = { GIROS, UNIDADES, normalizarUnidad };
