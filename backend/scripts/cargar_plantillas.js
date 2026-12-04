const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { mongoose, conectarMongo } = require('../src/config/mongodb');
const PlantillaGiro = require('../src/models/PlantillaGiro');
const { GIROS, UNIDADES } = require('../src/config/giros');

const plantillas = [
  {
    giro: 'Papelería',
    productos: [
      { nombre: 'Lápiz', unidad: 'pieza', campos: { marca: '', tamaño: '' } },
      { nombre: 'Cuaderno', unidad: 'pieza', campos: { hojas: 100, rayado: '' } },
      { nombre: 'Colores', unidad: 'caja', campos: { marca: '', tamaño: '' } }
    ],
    categorias: [
      { nombre: 'Insumos', tipo: 'gasto' },
      { nombre: 'Servicios', tipo: 'gasto' },
      { nombre: 'Renta', tipo: 'gasto' },
      { nombre: 'Ventas', tipo: 'ingreso' }
    ],
    presupuestoSugerido: 5000
  },
  {
    giro: 'Ferretería',
    productos: [
      { nombre: 'Tornillo galvanizado', unidad: 'pieza', campos: { medida: '', calibre: '', material: '' } },
      { nombre: 'Pintura vinílica', unidad: 'litro', campos: { medida: '', calibre: '', material: '' } },
      { nombre: 'Cemento gris', unidad: 'pieza', campos: { medida: '50 kg', calibre: '', material: 'Cemento' } }
    ],
    categorias: [
      { nombre: 'Insumos', tipo: 'gasto' },
      { nombre: 'Fletes', tipo: 'gasto' },
      { nombre: 'Renta', tipo: 'gasto' },
      { nombre: 'Ventas', tipo: 'ingreso' }
    ],
    presupuestoSugerido: 15000
  },
  {
    giro: 'Carnicería',
    productos: [
      { nombre: 'Bistec de res', unidad: 'kilo', campos: { corte: '', caducidad: '', merma: 0 } },
      { nombre: 'Pechuga de pollo', unidad: 'kilo', campos: { corte: '', caducidad: '', merma: 0 } },
      { nombre: 'Chorizo casero', unidad: 'kilo', campos: { tipo: '', caducidad: '' } }
    ],
    categorias: [
      { nombre: 'Insumos', tipo: 'gasto' },
      { nombre: 'Servicios', tipo: 'gasto' },
      { nombre: 'Mantenimiento', tipo: 'gasto' },
      { nombre: 'Ventas', tipo: 'ingreso' }
    ],
    presupuestoSugerido: 20000
  },
  {
    giro: 'Cafetería',
    productos: [
      { nombre: 'Café en grano', unidad: 'kilo', campos: { presentacion: '', fechaCaducidad: '' } },
      { nombre: 'Leche entera', unidad: 'litro', campos: { presentacion: '', fechaCaducidad: '' } },
      { nombre: 'Vaso desechable 12oz', unidad: 'caja', campos: { presentacion: 'Caja con 50 piezas', fechaCaducidad: '' } }
    ],
    categorias: [
      { nombre: 'Insumos', tipo: 'gasto' },
      { nombre: 'Servicios', tipo: 'gasto' },
      { nombre: 'Sueldos', tipo: 'gasto' },
      { nombre: 'Ventas', tipo: 'ingreso' }
    ],
    presupuestoSugerido: 10000
  },
  {
    giro: 'Taller mecánico',
    productos: [
      { nombre: 'Aceite sintético 5W-30', unidad: 'litro', campos: { marca: '', viscosidad: '5W-30' } },
      { nombre: 'Filtro de aceite', unidad: 'pieza', campos: { compatibilidad: '' } },
      { nombre: 'Balatas delanteras', unidad: 'caja', campos: { modeloAuto: '' } }
    ],
    categorias: [
      { nombre: 'Refacciones', tipo: 'gasto' },
      { nombre: 'Herramienta', tipo: 'gasto' },
      { nombre: 'Servicios', tipo: 'gasto' },
      { nombre: 'Servicios realizados', tipo: 'ingreso' }
    ],
    presupuestoSugerido: 12000
  },
  {
    giro: 'Estética',
    productos: [
      { nombre: 'Tinte permanente', unidad: 'pieza', campos: { tono: '', marca: '' } },
      { nombre: 'Shampoo profesional', unidad: 'litro', campos: { tipoCabello: '' } },
      { nombre: 'Peróxido 20 vol', unidad: 'litro', campos: { volumen: 20 } }
    ],
    categorias: [
      { nombre: 'Insumos', tipo: 'gasto' },
      { nombre: 'Servicios', tipo: 'gasto' },
      { nombre: 'Renta', tipo: 'gasto' },
      { nombre: 'Servicios realizados', tipo: 'ingreso' }
    ],
    presupuestoSugerido: 8000
  },
  {
    giro: 'Otro',
    productos: [],
    categorias: [
      { nombre: 'Insumos', tipo: 'gasto' },
      { nombre: 'Servicios', tipo: 'gasto' },
      { nombre: 'Renta', tipo: 'gasto' },
      { nombre: 'Sueldos', tipo: 'gasto' },
      { nombre: 'Ventas', tipo: 'ingreso' }
    ],
    presupuestoSugerido: 5000
  }
];

// Verifica que las plantillas coincidan con la lista única de giros y las unidades oficiales
function validarPlantillas() {
  const giros = plantillas.map((p) => p.giro);
  const faltan = GIROS.filter((g) => !giros.includes(g));
  const sobran = giros.filter((g) => !GIROS.includes(g));
  if (faltan.length || sobran.length) {
    throw new Error(`Giros inconsistentes. Faltan: [${faltan}] Sobran: [${sobran}]`);
  }
  for (const p of plantillas) {
    for (const prod of p.productos) {
      if (!UNIDADES.includes(prod.unidad)) throw new Error(`Unidad inválida "${prod.unidad}" en ${p.giro} / ${prod.nombre}`);
    }
  }
}

async function ejecutar() {
  try {
    validarPlantillas();
    if (typeof conectarMongo === 'function') {
      await conectarMongo();
    } else if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGO_URI);
    }

    for (const p of plantillas) {
      await PlantillaGiro.findOneAndUpdate({ giro: p.giro }, p, { upsert: true, new: true });
    }
    console.log('Plantillas cargadas correctamente en MongoDB Atlas:', plantillas.length);
  } catch (err) {
    console.error('Error al cargar plantillas:', err.message);
  } finally {
    await mongoose.disconnect();
  }
}

ejecutar();