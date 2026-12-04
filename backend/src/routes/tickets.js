const router = require('express').Router();
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('crypto');
const multer = require('multer');
const Tesseract = require('tesseract.js');
const auth = require('../middleware/auth');
const { interpretar } = require('../services/ocrTicket');
const FotoTicket = require('../models/FotoTicket');
const { mongoDisponible, conTimeout } = require('../services/mongoSeguro');

const CARPETA_UPLOADS = path.join(__dirname, '../../uploads');
const EXTENSIONES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/bmp': 'bmp' };

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

// POST /api/tickets -> (requiere sesión) Lee el ticket con OCR, guarda la foto y devuelve los datos para revisar
router.post('/', auth, (req, res, next) => {
  upload.single('ticket')(req, res, (err) => {
    if (err) {
      const mensaje = err.code === 'LIMIT_FILE_SIZE' ? 'La foto no debe pesar más de 5 MB' : 'No se pudo recibir la foto';
      return res.status(400).json({ error: mensaje });
    }
    next();
  });
}, async (req, res) => {
  if (!req.file || !EXTENSIONES[req.file.mimetype]) {
    return res.status(400).json({ error: 'Sube una foto del ticket (JPG, PNG, WEBP, GIF o BMP)' });
  }

  // 1. Guardar la foto: primero en MongoDB (sobrevive a los reinicios del hosting); si no se puede, en uploads/<negocioId>/.
  //    Solo se sirve con sesión del mismo negocio.
  let urlFoto = null;
  const archivo = `${randomUUID()}.${EXTENSIONES[req.file.mimetype]}`;
  let guardada = false;
  if (mongoDisponible()) {
    try {
      await conTimeout(FotoTicket.create({
        archivo, negocioId: req.usuario.negocioId, contentType: req.file.mimetype, datos: req.file.buffer
      }), 5000);
      guardada = true;
    } catch (e) {
      console.error('No se pudo guardar la foto en MongoDB:', e.message);
    }
  }
  if (!guardada) {
    try {
      const carpeta = path.join(CARPETA_UPLOADS, req.usuario.negocioId);
      await fs.promises.mkdir(carpeta, { recursive: true });
      await fs.promises.writeFile(path.join(carpeta, archivo), req.file.buffer);
      guardada = true;
    } catch (e) {
      console.error('No se pudo guardar la foto del ticket:', e.message);
    }
  }
  if (guardada) urlFoto = `/api/tickets/foto/${archivo}`;

  // 2. OCR
  try {
    const { data } = await Tesseract.recognize(req.file.buffer, 'spa');
    res.json({
      urlFoto,
      textoOCR: data.text,
      confianza: data.confidence,
      ...interpretar(data.text)
    });
  } catch (e) {
    console.error('Error de OCR:', e.message);
    // La foto quedó guardada: el usuario puede capturar los datos a mano y conservar el comprobante
    res.status(500).json({ error: 'No se pudo leer el ticket, intenta de nuevo o captura los datos a mano', urlFoto });
  }
});

// GET /api/tickets/foto/:archivo -> (requiere sesión) Devuelve la foto, solo del negocio del usuario
router.get('/foto/:archivo', auth, async (req, res) => {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp|gif|bmp)$/.test(req.params.archivo)) {
    return res.status(400).json({ error: 'Archivo no válido' });
  }
  res.set('Cache-Control', 'private, max-age=3600');

  // 1) MongoDB
  if (mongoDisponible()) {
    try {
      const foto = await conTimeout(
        FotoTicket.findOne({ archivo: req.params.archivo, negocioId: req.usuario.negocioId }).lean().maxTimeMS(3000)
      );
      if (foto) return res.type(foto.contentType || 'application/octet-stream').send(Buffer.from(foto.datos.buffer || foto.datos));
    } catch (e) { /* se prueba el disco */ }
  }

  // 2) Disco (fotos antiguas o guardadas mientras Mongo estaba caído)
  const ruta = path.join(CARPETA_UPLOADS, req.usuario.negocioId, req.params.archivo);
  if (!fs.existsSync(ruta)) return res.status(404).json({ error: 'Foto no encontrada' });
  res.sendFile(ruta);
});

module.exports = router;
