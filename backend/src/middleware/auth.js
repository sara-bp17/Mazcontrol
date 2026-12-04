const jwt = require('jsonwebtoken');

module.exports = function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.replace(/^Bearer\s+/i, '');
  try {
    const datos = jwt.verify(token, process.env.JWT_SECRET);
    // Los tokens de un solo propósito (restablecer contraseña) no sirven como sesión
    if (datos.proposito || !datos.negocioId) throw new Error('Token no es de sesión');
    req.usuario = datos;
    next();
  } catch (e) {
    res.status(401).json({ error: 'Sesión no válida' });
  }
};
