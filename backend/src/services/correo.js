const nodemailer = require('nodemailer');

let transporte = null;

function obtenerTransporte() {
  if (transporte) return transporte;
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
  const puerto = Number(process.env.SMTP_PORT) || 587;
  transporte = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: puerto,
    secure: puerto === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transporte;
}

// Envía el código de verificación. Sin SMTP configurado (desarrollo) lo imprime en la consola del servidor.
async function enviarCodigoRecuperacion(correo, codigo) {
  const t = obtenerTransporte();
  if (!t) {
    console.warn(`[DEV] SMTP no configurado. Código de recuperación para ${correo}: ${codigo}`);
    return;
  }
  await t.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: correo,
    subject: 'Tu código de verificación de Mazcontrol',
    text: `Tu código de verificación es ${codigo}. Vence en 10 minutos. Si no lo solicitaste, ignora este mensaje.`,
    html: `<p>Tu código de verificación de Mazcontrol es:</p>
           <p style="font-size:28px;font-weight:700;letter-spacing:6px">${codigo}</p>
           <p>Vence en 10 minutos. Si no lo solicitaste, ignora este mensaje.</p>`,
  });
}

module.exports = { enviarCodigoRecuperacion };
