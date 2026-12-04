// Interpretación del texto que devuelve el OCR de un ticket (fecha, total y productos).
// Funciones puras para poder probarlas sin Tesseract.

const MESES = {
  enero: 1, ene: 1, jan: 1, january: 1,
  febrero: 2, feb: 2, february: 2,
  marzo: 3, mar: 3, march: 3,
  abril: 4, abr: 4, apr: 4, april: 4,
  mayo: 5, may: 5,
  junio: 6, jun: 6, june: 6,
  julio: 7, jul: 7, july: 7,
  agosto: 8, ago: 8, aug: 8, august: 8,
  septiembre: 9, setiembre: 9, sept: 9, sep: 9, set: 9, september: 9,
  octubre: 10, oct: 10, october: 10,
  noviembre: 11, nov: 11, november: 11,
  diciembre: 12, dic: 12, dec: 12, december: 12,
};
const NOMBRES_MES = Object.keys(MESES).sort((a, b) => b.length - a.length).join('|');

const quitarAcentos = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '');

function armarFecha(anio, mes, dia) {
  let a = Number(anio);
  const m = Number(mes);
  const d = Number(dia);
  if (String(anio).length === 2) a += 2000;
  if (!(m >= 1 && m <= 12) || !(d >= 1 && d <= 31) || a < 2000 || a > 2100) return null;
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCMonth() !== m - 1) return null; // ej. 31 de febrero
  return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function extraerFecha(textoOriginal) {
  const texto = quitarAcentos(String(textoOriginal || '')).toLowerCase();
  let m;

  // AAAA-MM-DD / AAAA/MM/DD
  m = texto.match(/\b(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})\b/);
  if (m) { const f = armarFecha(m[1], m[2], m[3]); if (f) return f; }

  // DD de MES de AAAA  |  DD MES AAAA  |  DD-MES-AA  |  DD/MES/AAAA
  m = texto.match(new RegExp(`\\b(\\d{1,2})\\s*(?:de\\s+)?[\\/.\\-\\s]?\\s*(${NOMBRES_MES})\\.?\\s*(?:de\\s+|del\\s+)?[\\/.\\-\\s,]?\\s*(\\d{4}|\\d{2})\\b`));
  if (m) { const f = armarFecha(m[3], MESES[m[2]], m[1]); if (f) return f; }

  // MES DD, AAAA  |  MES DD AAAA
  m = texto.match(new RegExp(`\\b(${NOMBRES_MES})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`));
  if (m) { const f = armarFecha(m[3], MESES[m[1]], m[2]); if (f) return f; }

  // DD/MM/AAAA | DD-MM-AA | DD.MM.AAAA (formato latino: día primero)
  m = texto.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})\b/);
  if (m) { const f = armarFecha(m[3], m[2], m[1]); if (f) return f; }

  return null;
}

// "1,234.50" -> 1234.5 ; "150,00" -> 150 ; "1.234,50" -> 1234.5
function aNumero(valor) {
  let s = String(valor).replace(/[^\d.,]/g, '');
  if (!s) return NaN;
  const ultimaComa = s.lastIndexOf(',');
  const ultimoPunto = s.lastIndexOf('.');
  const decimalComa = ultimaComa > ultimoPunto && s.length - ultimaComa - 1 <= 2;
  if (decimalComa) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  return parseFloat(s);
}

const PRECIO = '\\$?\\s*(\\d[\\d.,]*)';
const IGNORAR = /\b(sub\s*total|subtotal|iva|i\.v\.a|total|cambio|efectivo|tarjeta|credito|debito|folio|ticket|fecha|hora|rfc|gracias|descuento|propina|pago|pagado|recibido|sucursal|caja|cajero|tel|telefono|www|direccion|domicilio|factura|articulos|art[ií]culos)\b/i;

function extraerProductos(lineas) {
  const productos = [];

  for (const crudo of lineas) {
    const linea = crudo.replace(/\s{2,}/g, ' ').trim();
    if (!linea || IGNORAR.test(linea)) continue;
    let m;

    // 1) cantidad + producto + precio unitario + importe        (1 Pastel de chocolate $300.00 $300.00)
    m = linea.match(new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s*[xX]?\\s+(\\D.*?)\\s+${PRECIO}\\s+${PRECIO}$`));
    if (m) {
      const cantidad = aNumero(m[1]);
      if (cantidad > 0) {
        productos.push({ cantidad, nombre: m[2].trim(), precioUnitario: aNumero(m[3]), importe: aNumero(m[4]) });
        continue;
      }
    }

    // 2) producto + cantidad x precio = importe                (Pastel 2 x 150.00 = 300.00)
    m = linea.match(new RegExp(`^(\\D.*?)\\s+(\\d+(?:[.,]\\d+)?)\\s*[xX*]\\s*${PRECIO}\\s*=?\\s*${PRECIO}$`));
    if (m) {
      productos.push({ cantidad: aNumero(m[2]), nombre: m[1].trim(), precioUnitario: aNumero(m[3]), importe: aNumero(m[4]) });
      continue;
    }

    // 3) cantidad + producto + un solo precio                  (2 x Pan dulce $20.00  |  2 Pan 20.00)
    m = linea.match(new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s*[xX]?\\s+([a-zA-ZáéíóúÁÉÍÓÚñÑ].*?)\\s+${PRECIO}$`));
    if (m) {
      const cantidad = aNumero(m[1]);
      const importe = aNumero(m[3]);
      if (cantidad > 0 && Number.isFinite(importe)) {
        productos.push({ cantidad, nombre: m[2].trim(), precioUnitario: +(importe / cantidad).toFixed(2), importe });
        continue;
      }
    }

    // 4) producto + precio (sin cantidad: se asume 1)           (Refresco 600ml    $18.00)
    m = linea.match(new RegExp(`^([a-zA-ZáéíóúÁÉÍÓÚñÑ][^$]*?)\\s+\\$?\\s*(\\d[\\d,]*[.,]\\d{2})$`));
    if (m) {
      const importe = aNumero(m[2]);
      if (Number.isFinite(importe) && m[1].trim().length >= 2) {
        productos.push({ cantidad: 1, nombre: m[1].trim(), precioUnitario: importe, importe });
      }
    }
  }

  return productos.filter((p) => Number.isFinite(p.cantidad) && Number.isFinite(p.importe));
}

// Último importe de una línea (prefiere números con 2 decimales: ignora basura del OCR como "1$" antes del monto)
function ultimoImporte(linea) {
  const nums = linea.match(/\d[\d.,]*\d|\d/g) || [];
  const conDecimales = nums.filter((n) => /[.,]\d{2}$/.test(n));
  const candidato = (conDecimales.length ? conDecimales : nums).slice(-1)[0];
  const v = candidato ? aNumero(candidato) : NaN;
  return Number.isFinite(v) ? v : null;
}

function extraerTotal(texto) {
  // Se toma el ÚLTIMO renglón con "total" (no "subtotal") del ticket
  const lineas = String(texto || '').split('\n');
  let total = null;
  for (const l of lineas) {
    if (/(?<![a-z])total/i.test(l) && !/sub\s*total/i.test(l)) {
      const v = ultimoImporte(l);
      if (v !== null) total = v;
    }
  }
  if (total === null) {
    for (const l of lineas) {
      if (/(importe|a\s+pagar)/i.test(l)) {
        const v = ultimoImporte(l);
        if (v !== null) total = v;
      }
    }
  }
  return total;
}

function interpretar(texto) {
  const lineas = String(texto || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return {
    monto: extraerTotal(texto),
    fecha: extraerFecha(texto),
    productosDetectados: extraerProductos(lineas),
    lineas,
  };
}

module.exports = { extraerFecha, extraerProductos, extraerTotal, interpretar, aNumero };
