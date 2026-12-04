/* =====================================================================
   Mazcontrol · cliente de la API (compartido por todas las páginas)
   - Sesión y perfil del negocio (giro real)
   - Modo degradado cuando TiDB no responde (503 / sin red):
       · banner "Sin conexión con la base de datos"
       · leyenda "Datos de la última actualización" con el último caché leído
       · botones de guardar deshabilitados
       · formularios: "La transacción no se completó. No se registró ningún cambio." + Reintentar
   - Caché de SOLO LECTURA aislado por negocioId (nunca se mezcla con datos vivos)
   - Campana de notificaciones con alertas reales (/api/alertas)
   ===================================================================== */
const API = '/api';

const MSG_SIN_CONEXION = 'Sin conexión con la base de datos';
const MSG_ULTIMA_ACTUALIZACION = 'Datos de la última actualización';
const MSG_TRANSACCION = 'La transacción no se completó. No se registró ningún cambio.';
const GIROS_RESPALDO = ['Papelería', 'Ferretería', 'Carnicería', 'Cafetería', 'Taller mecánico', 'Estética', 'Otro'];
const UNIDADES = ['pieza', 'caja', 'kilo', 'metro', 'litro'];

/* ---------------------------------------------------------------- utilidades */
function escaparHtml(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatoMoneda(n) {
  return Number(n || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
}

function fechaHoy() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function mostrarAviso(mensaje) {
  let contenedor = document.getElementById('avisoGlobal');
  if (!contenedor) {
    contenedor = document.createElement('div');
    contenedor.id = 'avisoGlobal';
    contenedor.setAttribute('role', 'status');
    contenedor.style.cssText = [
      'position:fixed', 'bottom:20px', 'right:20px', 'z-index:9999', 'max-width:360px',
      'padding:12px 16px', 'border-radius:10px', 'background:#0f172a', 'color:#ffffff',
      'font-family:inherit', 'font-size:13.5px', 'box-shadow:0 8px 24px rgba(15,23,42,0.2)',
      'transition:opacity 0.2s ease'
    ].join(';');
    document.body.appendChild(contenedor);
  }
  contenedor.textContent = mensaje;
  contenedor.style.opacity = '1';
  contenedor.style.display = 'block';
  clearTimeout(mostrarAviso._timer);
  mostrarAviso._timer = setTimeout(() => {
    contenedor.style.opacity = '0';
    setTimeout(() => { contenedor.style.display = 'none'; }, 200);
  }, 4000);
}

/* ------------------------------------------------------------------- sesión */
const CLAVES_LEGADO = [
  'mazcontrol_movimientos', 'mazcontrol_productos', 'mazcontrol_productos_edits',
  'mazcontrol_categorias', 'mazcontrol_presupuestos'
];

function obtenerToken() {
  return localStorage.getItem('token');
}

function usuarioActual() {
  try { return JSON.parse(localStorage.getItem('mazcontrol_perfil') || 'null') || {}; } catch (_) { return {}; }
}

function guardarPerfil(datos) {
  if (!datos) return;
  const previo = usuarioActual();
  const perfil = {
    ...previo,
    ...(datos.negocioId && { negocioId: datos.negocioId }),
    ...(datos.nombre && { nombre: datos.nombre }),
    ...(datos.correo && { correo: datos.correo }),
    ...(datos.nombreNegocio && { nombreNegocio: datos.nombreNegocio }),
    ...(datos.giro && { giro: datos.giro })
  };
  localStorage.setItem('mazcontrol_perfil', JSON.stringify(perfil));
  if (perfil.nombre) localStorage.setItem('usuarioNombre', perfil.nombre);
}

function guardarSesion(datos) {
  if (datos && datos.token) localStorage.setItem('token', datos.token);
  guardarPerfil(datos);
}

// Borra la sesión y TODO el caché local (el caché de un usuario nunca debe verlo otro)
function limpiarDatosLocales() {
  CLAVES_LEGADO.forEach((k) => localStorage.removeItem(k));
  Object.keys(localStorage)
    .filter((k) => k.startsWith('mazcontrol_cache:'))
    .forEach((k) => localStorage.removeItem(k));
}

function cerrarSesion(redirigirA = 'login.html') {
  localStorage.removeItem('token');
  localStorage.removeItem('usuarioNombre');
  localStorage.removeItem('mazcontrol_perfil');
  limpiarDatosLocales();
  if (redirigirA) window.location.href = redirigirA;
}

function exigirSesion(redirigirA = 'login.html') {
  if (!obtenerToken()) {
    window.location.href = redirigirA;
    return false;
  }
  return true;
}

// Trae el perfil real (negocio, giro, correo) desde TiDB y lo guarda
async function cargarPerfil() {
  const perfil = await llamarApi('/auth/me', 'GET', undefined, { mostrarError: false, redirigirEn401: true });
  const previo = usuarioActual();
  if (previo.negocioId && perfil.negocioId && previo.negocioId !== perfil.negocioId) limpiarDatosLocales();
  guardarPerfil(perfil);
  return perfil;
}

async function obtenerGiros() {
  try {
    const lista = await fetch(API + '/auth/giros').then((r) => (r.ok ? r.json() : Promise.reject()));
    return Array.isArray(lista) && lista.length ? lista : GIROS_RESPALDO;
  } catch (_) {
    return GIROS_RESPALDO;
  }
}

/* ------------------------------------------------- caché aislado por negocio */
function _claveCache(clave) {
  const negocio = usuarioActual().negocioId || 'sin-negocio';
  return `mazcontrol_cache:${negocio}:${clave}`;
}

function cacheGuardar(clave, datos) {
  try {
    localStorage.setItem(_claveCache(clave), JSON.stringify({ datos, guardadoEn: new Date().toISOString() }));
  } catch (_) { /* almacenamiento lleno: se ignora */ }
}

function cacheLeer(clave) {
  try { return JSON.parse(localStorage.getItem(_claveCache(clave)) || 'null'); } catch (_) { return null; }
}

/* ------------------------------------------------- estado de conexión / TiDB */
const MazEstado = {
  tidbCaida: false,
  ultimaActualizacion: null // ISO del caché más reciente mostrado
};

function _esCaida(error, status) {
  return status === 502 || status === 503 || status === 504 || (error && error.name === 'TypeError');
}

function _textoFecha(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
}

function _asegurarBanner() {
  let b = document.getElementById('mz-banner');
  if (!b) {
    b = document.createElement('div');
    b.id = 'mz-banner';
    b.setAttribute('role', 'alert');
    b.style.cssText = 'position:sticky;top:0;z-index:9998;display:none;padding:10px 16px;background:#b45309;color:#fff;font:600 13.5px/1.4 Inter,system-ui,sans-serif;text-align:center';
    document.body.insertBefore(b, document.body.firstChild);
  }
  return b;
}

// Habilita o deshabilita todos los botones de guardar mientras TiDB está caído
function deshabilitarGuardado(deshabilitar) {
  document.querySelectorAll('button[type="submit"], .guardar, [data-guardar]').forEach((btn) => {
    if (deshabilitar) {
      if (btn.dataset.textoOriginal === undefined) btn.dataset.textoOriginal = btn.textContent;
      btn.disabled = true;
      btn.title = MSG_SIN_CONEXION;
      btn.textContent = MSG_SIN_CONEXION;
    } else if (btn.dataset.textoOriginal !== undefined) {
      btn.disabled = false;
      btn.title = '';
      // Solo se restaura si el botón sigue mostrando el aviso (la página pudo cambiarle el texto mientras tanto)
      if (btn.textContent === MSG_SIN_CONEXION) btn.textContent = btn.dataset.textoOriginal;
      delete btn.dataset.textoOriginal;
    }
  });
}

function actualizarBanner() {
  const b = _asegurarBanner();
  if (MazEstado.tidbCaida) {
    const partes = [MSG_SIN_CONEXION];
    if (MazEstado.ultimaActualizacion) partes.push(`${MSG_ULTIMA_ACTUALIZACION}: ${_textoFecha(MazEstado.ultimaActualizacion)}`);
    b.textContent = partes.join(' · ');
    b.style.display = 'block';
  } else {
    b.style.display = 'none';
  }
  deshabilitarGuardado(MazEstado.tidbCaida);
}

function marcarTidbCaida(caida) {
  const cambio = MazEstado.tidbCaida !== caida;
  MazEstado.tidbCaida = caida;
  if (!caida) MazEstado.ultimaActualizacion = null;
  if (cambio || caida) actualizarBanner();
  if (caida) _vigilarRecuperacion();
}

let _vigia = null;
function _vigilarRecuperacion() {
  if (_vigia) return;
  _vigia = setInterval(async () => {
    try {
      const r = await fetch(API + '/salud');
      const estado = await r.json();
      if (estado.tidb === 'ok') {
        clearInterval(_vigia);
        _vigia = null;
        marcarTidbCaida(false);
        mostrarAviso('Se restableció la conexión. Recarga los datos para ver lo más reciente.');
      }
    } catch (_) { /* sigue sin servidor */ }
  }, 15000);
}

// Muestra el aviso de transacción fallida en un contenedor, conservando lo capturado, con botón de reintento
function mostrarErrorTransaccion(contenedor, reintentar) {
  const el = typeof contenedor === 'string' ? document.getElementById(contenedor) : contenedor;
  if (!el) { mostrarAviso(MSG_TRANSACCION); return; }
  el.innerHTML = '';
  el.setAttribute('role', 'alert');
  el.style.cssText = 'display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:12px 0;padding:12px 14px;border-radius:10px;background:#fef2f2;color:#991b1b;border:1px solid #fecaca;font-size:14px';
  const texto = document.createElement('span');
  texto.textContent = MSG_TRANSACCION;
  el.appendChild(texto);
  if (typeof reintentar === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Reintentar';
    btn.style.cssText = 'padding:6px 14px;border-radius:8px;border:1px solid #991b1b;background:#fff;color:#991b1b;font-weight:600;cursor:pointer';
    btn.addEventListener('click', () => { el.style.display = 'none'; reintentar(); });
    el.appendChild(btn);
  }
  el.style.display = 'flex';
}

/* ---------------------------------------------------------------- llamadas */
async function _procesarRespuesta(respuesta, redirigirEn401) {
  const texto = await respuesta.text();
  let datos = {};
  if (texto) {
    try { datos = JSON.parse(texto); } catch (_) { datos = { error: texto.slice(0, 200) }; }
  }
  if (!respuesta.ok) {
    if (respuesta.status === 401 && redirigirEn401) cerrarSesion('login.html');
    const err = new Error(datos.error || `Error ${respuesta.status}`);
    err.status = respuesta.status;
    err.datos = datos;
    throw err;
  }
  return datos;
}

/**
 * Llama a la API.
 *  opciones.redirigirEn401 (true)  · vuelve al login si la sesión venció
 *  opciones.mostrarError   (true)  · muestra el aviso con el mensaje de error
 *  opciones.cache          (clave) · solo GET: guarda la respuesta y, si TiDB está caído, devuelve el último caché
 * Si TiDB está caído y es una escritura, lanza un error con err.sinConexion = true (no se guarda nada).
 */
async function llamarApi(ruta, metodo = 'GET', cuerpo, opciones = {}) {
  const { redirigirEn401 = true, mostrarError = true, cache = null } = opciones;
  const token = obtenerToken();
  const esLectura = metodo === 'GET';

  if (!esLectura && MazEstado.tidbCaida) {
    const err = new Error(MSG_TRANSACCION);
    err.sinConexion = true;
    if (mostrarError) mostrarAviso(MSG_TRANSACCION);
    throw err;
  }

  const headers = { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) };

  try {
    const respuesta = await fetch(API + ruta, {
      method: metodo,
      headers,
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined
    });
    if (_esCaida(null, respuesta.status)) throw Object.assign(new Error(MSG_SIN_CONEXION), { status: respuesta.status, caida: true });
    const datos = await _procesarRespuesta(respuesta, redirigirEn401);
    marcarTidbCaida(false);
    if (esLectura && cache) cacheGuardar(cache, datos);
    return datos;
  } catch (e) {
    const caida = e.caida || _esCaida(e, e.status);
    if (caida) {
      if (esLectura && cache) {
        const guardado = cacheLeer(cache);
        if (guardado) {
          MazEstado.ultimaActualizacion = guardado.guardadoEn;
          marcarTidbCaida(true);
          return guardado.datos; // respaldo de solo lectura
        }
      }
      marcarTidbCaida(true);
      e.sinConexion = true;
      e.message = esLectura ? MSG_SIN_CONEXION : MSG_TRANSACCION;
    }
    if (mostrarError) mostrarAviso(e && e.message ? e.message : 'No se pudo conectar con el servidor');
    throw e;
  }
}

// Subida de archivos (foto del ticket) con la sesión
async function subirTicket(archivo) {
  const form = new FormData();
  form.append('ticket', archivo);
  const respuesta = await fetch(API + '/tickets', {
    method: 'POST',
    headers: { Authorization: `Bearer ${obtenerToken()}` },
    body: form
  });
  return _procesarRespuesta(respuesta, true);
}

// La foto del ticket requiere sesión: se descarga con el token y se muestra como URL temporal
async function obtenerFotoTicket(urlFoto) {
  if (!urlFoto) return null;
  const respuesta = await fetch(urlFoto, { headers: { Authorization: `Bearer ${obtenerToken()}` } });
  if (!respuesta.ok) return null;
  return URL.createObjectURL(await respuesta.blob());
}

/* ------------------------------------------------------------- productos */
// Compatibilidad: lista de productos (API; si TiDB cae, último caché de SOLO lectura de ESTE negocio)
async function obtenerProductosConRespaldo() {
  try {
    const datos = await llamarApi('/productos', 'GET', undefined, {
      redirigirEn401: false, mostrarError: false, cache: 'productos'
    });
    return Array.isArray(datos) ? datos : [];
  } catch (_) {
    return [];
  }
}

/* ------------------------------------------------- campana de notificaciones */
const SELECTOR_CAMPANAS =
  '.campana, .bell, .notification, .notif-btn, .bell-btn, #btnCampana, #btnNotificaciones, #bellBtn, [aria-label="Notificaciones"]';

// El punto rojo solo debe verse cuando el botón tiene la clase "con-alerta".
(function inyectarEstiloPuntoNotificacion() {
  const style = document.createElement('style');
  style.textContent = `
    .campana::after, .bell .dot, .bell-dot, .notif-dot { display: none !important; }
    .campana.con-alerta::after,
    .bell.con-alerta .dot,
    .con-alerta > .bell-dot,
    .con-alerta > .notif-dot { display: block !important; }
    #mz-alertas { position: fixed; top: 64px; right: 20px; z-index: 9997; width: min(380px, calc(100vw - 24px)); max-height: 70vh; overflow: auto;
      background: #fff; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 12px; box-shadow: 0 12px 32px rgba(15,23,42,.18);
      font: 14px/1.4 Inter, system-ui, sans-serif; display: none; }
    body.dark-mode #mz-alertas { background: #111827; color: #f9fafb; border-color: #1f2937; }
    #mz-alertas h3 { margin: 0; padding: 12px 14px; font-size: 14px; border-bottom: 1px solid #e2e8f0; }
    body.dark-mode #mz-alertas h3 { border-color: #1f2937; }
    #mz-alertas a, #mz-alertas p { display: block; padding: 10px 14px; margin: 0; color: inherit; text-decoration: none; border-bottom: 1px solid #f1f5f9; }
    body.dark-mode #mz-alertas a, body.dark-mode #mz-alertas p { border-color: #1f2937; }
    #mz-alertas a:hover { background: rgba(37,99,235,.08); }
    #mz-alertas .critico { border-left: 4px solid #ef4444; }
    #mz-alertas .aviso { border-left: 4px solid #f59e0b; }
  `;
  document.head.appendChild(style);
})();

let _alertas = [];

async function refrescarAlertas() {
  if (!obtenerToken()) return [];
  try {
    const r = await llamarApi('/alertas', 'GET', undefined, { redirigirEn401: false, mostrarError: false, cache: 'alertas' });
    _alertas = Array.isArray(r.alertas) ? r.alertas : [];
  } catch (_) {
    _alertas = [];
  }
  document.querySelectorAll(SELECTOR_CAMPANAS).forEach((btn) => {
    btn.classList.toggle('con-alerta', _alertas.length > 0);
    btn.classList.toggle('tiene-alerta', _alertas.length > 0);
  });
  return _alertas;
}

// Compatibilidad con el nombre anterior
const actualizarIndicadoresCampana = refrescarAlertas;

function _panelAlertas() {
  let p = document.getElementById('mz-alertas');
  if (!p) {
    p = document.createElement('div');
    p.id = 'mz-alertas';
    document.body.appendChild(p);
    document.addEventListener('click', (e) => {
      if (p.style.display === 'block' && !p.contains(e.target) && !e.target.closest(SELECTOR_CAMPANAS)) p.style.display = 'none';
    });
  }
  return p;
}

async function revisarResurtidoCampana() {
  const panel = _panelAlertas();
  if (panel.style.display === 'block') { panel.style.display = 'none'; return; }
  await refrescarAlertas();
  const cuerpo = _alertas.length
    ? _alertas.map((a) => `<a class="${escaparHtml(a.nivel)}" href="${escaparHtml(a.enlace || '#')}">${escaparHtml(a.mensaje)}</a>`).join('')
    : '<p>Todo en orden: no hay alertas de presupuesto ni de stock.</p>';
  panel.innerHTML = `<h3>Notificaciones (${_alertas.length})</h3>${cuerpo}`;
  panel.style.display = 'block';
}

function inicializarCampanas() {
  document.querySelectorAll(SELECTOR_CAMPANAS).forEach((btn) => {
    if (btn.dataset.campanaLista) return;
    btn.dataset.campanaLista = '1';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      revisarResurtidoCampana();
    });
  });
  refrescarAlertas();
}

if (!window.__mzAlertasIntervalo) {
  window.__mzAlertasIntervalo = setInterval(() => { if (!document.hidden) refrescarAlertas(); }, 60000);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', inicializarCampanas);
} else {
  inicializarCampanas();
}
