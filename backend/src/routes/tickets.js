const router = require('express').Router();
const multer = require('multer');
const Tesseract = require('tesseract.js');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

function extraerFecha(texto) {
  // Formato AAAA-MM-DD (ej. 2025-12-07)
  const iso = texto.match(/(\d{4})[\/-](\d{2})[\/-](\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  // Formato DD/MM/AAAA o DD/MM/AA (ej. 07/12/2025)
  const latam = texto.match(/(\d{2})[\/-](\d{2})[\/-](\d{2,4})/);
  if (latam) {
    const anio = latam[3].length === 2 ? `20${latam[3]}` : latam[3];
    return `${anio}-${latam[2]}-${latam[1]}`;
  }

  return null;
}

function extraerProductos(lineas) {
  const productos = [];
  const ignorar = /\b(subtotal|iva|total|cambio|efectivo|tarjeta)\b/i;

  for (const linea of lineas) {
    if (ignorar.test(linea)) continue;

    // Formato: cantidad + producto + precio unitario + importe (ej. 1 Pastel de chocolat $300.00 $300.00)
    const dosPrecios = linea.match(/^(\d+(?:\.\d+)?)\s+(.+?)\s+\$?\s*([\d.,]+)\s+\$?\s*([\d.,]+)$/);
    if (dosPrecios) {
      productos.push({
        cantidad: parseFloat(dosPrecios[1]),
        nombre: dosPrecios[2].trim(),
        precioUnitario: parseFloat(dosPrecios[3].replace(/,/g, '')),
        importe: parseFloat(dosPrecios[4].replace(/,/g, ''))
      });
      continue;
    }

    // Formato alternativo: cantidad + producto + un solo precio con signo $
    const unPrecio = linea.match(/^(\d+(?:\.\d+)?)\s+([a-zA-ZáéíóúÁÉÍÓÚñÑ].+?)\s+\$\s*([\d.,]+)$/);
    if (unPrecio) {
      const importe = parseFloat(unPrecio[3].replace(/,/g, ''));
      const cantidad = parseFloat(unPrecio[1]);
      productos.push({
        cantidad,
        nombre: unPrecio[2].trim(),
        precioUnitario: +(importe / cantidad).toFixed(2),
        importe
      });
    }
  }

  return productos;
}

function interpretar(texto) {
  const total = texto.match(/\btotal\b[^\d]{0,10}\$?\s*([\d.,]+)/i);
  const lineas = texto.split('\n').map(l => l.trim()).filter(Boolean);

  return {
    monto: total ? parseFloat(total[1].replace(/,/g, '')) : null,
    fecha: extraerFecha(texto),
    productosDetectados: extraerProductos(lineas),
    lineas
  };
}

router.post('/', upload.single('ticket'), async (req, res) => {
  if (!req.file || !req.file.mimetype.startsWith('image/')) {
    return res.status(400).json({ error: 'Sube una foto del ticket' });
  }

  try {
    const { data } = await Tesseract.recognize(req.file.buffer, 'spa');
    res.json({
      textoOCR: data.text,
      confianza: data.confidence,
      ...interpretar(data.text)
    });
  } catch (e) {
    res.status(500).json({ error: 'No se pudo leer el ticket, intenta de nuevo' });
  }
});

module.exports = router;