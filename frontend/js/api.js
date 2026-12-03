const API = '/api';

function mostrarAviso(mensaje) {
  let contenedor = document.getElementById('avisoGlobal');
  if (!contenedor) {
    contenedor = document.createElement('div');
    contenedor.id = 'avisoGlobal';
    contenedor.setAttribute('role', 'status');
    contenedor.style.cssText = [
      'position:fixed',
      'bottom:20px',
      'right:20px',
      'z-index:9999',
      'max-width:360px',
      'padding:12px 16px',
      'border-radius:10px',
      'background:#0f172a',
      'color:#ffffff',
      'font-family:inherit',
      'font-size:13.5px',
      'box-shadow:0 8px 24px rgba(15,23,42,0.2)',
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
    setTimeout(() => {
      contenedor.style.display = 'none';
    }, 200);
  }, 4000);
}

function obtenerToken() {
  return localStorage.getItem('token');
}

function guardarSesion(datos) {
  if (datos && datos.token) {
    localStorage.setItem('token', datos.token);
  }
  if (datos && datos.nombre) {
    localStorage.setItem('usuarioNombre', datos.nombre);
  }
}

function cerrarSesion(redirigirA = 'login.html') {
  localStorage.removeItem('token');
  localStorage.removeItem('usuarioNombre');
  if (redirigirA) {
    window.location.href = redirigirA;
  }
}

function exigirSesion(redirigirA = 'login.html') {
  const token = obtenerToken();
  if (!token) {
    window.location.href = redirigirA;
    return false;
  }
  return true;
}

async function llamarApi(ruta, metodo = 'GET', cuerpo, opciones = {}) {
  const { redirigirEn401 = true, mostrarError = true } = opciones;
  const token = obtenerToken();

  const headers = {
    'Content-Type': 'application/json',
    ...(token && { Authorization: `Bearer ${token}` })
  };

  try {
    const respuesta = await fetch(API + ruta, {
      method: metodo,
      headers,
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined
    });

    const texto = await respuesta.text();
    let datos = {};
    if (texto) {
      try {
        datos = JSON.parse(texto);
      } catch (_) {
        datos = { error: texto };
      }
    }

    if (!respuesta.ok) {
      if (respuesta.status === 401 && redirigirEn401) {
        cerrarSesion('login.html');
      }
      throw new Error(datos.error || `Error ${respuesta.status}`);
    }

    return datos;
  } catch (e) {
    const mensaje = e && e.message ? e.message : 'No se pudo conectar con el servidor';
    if (mostrarError) {
      mostrarAviso(mensaje);
    }
    throw e;
  }
}

const SELECTOR_CAMPANAS =
  '.campana, .bell, .notification, .notif-btn, #btnCampana, #btnNotificaciones, [aria-label="Notificaciones"]';

// El punto rojo solo debe verse cuando el botón tiene la clase "con-alerta".
(function inyectarEstiloPuntoNotificacion() {
  const style = document.createElement('style');
  style.textContent = `
    .campana::after, .bell .dot, .bell-dot, .notif-dot { display: none !important; }
    .campana.con-alerta::after,
    .bell.con-alerta .dot,
    .con-alerta > .bell-dot,
    .con-alerta > .notif-dot { display: block !important; }
  `;
  document.head.appendChild(style);
})();

function _obtenerProductosCombinadosLocales() {
  let base = [];
  let edits = {};
  try {
    const raw = JSON.parse(localStorage.getItem('mazcontrol_productos') || '[]');
    if (Array.isArray(raw)) base = raw;
  } catch (_) {}
  try {
    const rawEdits = JSON.parse(localStorage.getItem('mazcontrol_productos_edits') || '{}');
    if (rawEdits && typeof rawEdits === 'object') edits = rawEdits;
  } catch (_) {}

  return base.map((p) => {
    const pid = p.id ?? p._id;
    const ed = pid !== undefined && pid !== null ? edits[String(pid)] : null;
    return ed ? { ...p, ...ed } : p;
  });
}

async function obtenerProductosConRespaldo() {
  let lista = _obtenerProductosCombinadosLocales();
  try {
    const datos = await llamarApi('/productos', 'GET', undefined, {
      redirigirEn401: false,
      mostrarError: false
    });
    const apiLista = Array.isArray(datos)
      ? datos
      : Array.isArray(datos?.productos)
        ? datos.productos
        : Array.isArray(datos?.data)
          ? datos.data
          : null;

    if (apiLista) {
      let edits = {};
      try {
        const rawEdits = JSON.parse(localStorage.getItem('mazcontrol_productos_edits') || '{}');
        if (rawEdits && typeof rawEdits === 'object') edits = rawEdits;
      } catch (_) {}

      lista = apiLista.map((p) => {
        const pid = p.id ?? p._id;
        const ed = pid !== undefined && pid !== null ? edits[String(pid)] : null;
        return ed ? { ...p, ...ed } : p;
      });
    }
  } catch (_) {}
  return lista;
}

async function actualizarIndicadoresCampana() {
  const lista = await obtenerProductosConRespaldo();
  const porResurtir = lista.filter(
    (p) => Number(p.stock_actual ?? p.stock ?? 0) <= Number(p.stock_minimo ?? 0)
  );
  const hayAlertas = porResurtir.length > 0;

  const botones = document.querySelectorAll(SELECTOR_CAMPANAS);
  botones.forEach((btn) => {
    btn.classList.toggle('con-alerta', hayAlertas);
    btn.classList.toggle('tiene-alerta', hayAlertas);
  });
}

async function revisarResurtidoCampana() {
  try {
    const lista = await obtenerProductosConRespaldo();
    const porResurtir = lista.filter(
      (p) => Number(p.stock_actual ?? p.stock ?? 0) <= Number(p.stock_minimo ?? 0)
    );

    if (!porResurtir.length) {
      mostrarAviso('No hay productos por resurtir');
      return;
    }

    const items = porResurtir
      .map((p) => `${p.nombre} (${Number(p.stock_actual ?? p.stock ?? 0) || 0} ${p.unidad || 'unidad'})`)
      .join(', ');

    mostrarAviso(`Productos por resurtir (${porResurtir.length}): ${items}`);
  } catch (_) {
    mostrarAviso('No se pudieron consultar los productos por resurtir');
  }
}

function inicializarCampanas() {
  const botones = document.querySelectorAll(SELECTOR_CAMPANAS);
  botones.forEach((btn) => {
    if (btn.dataset.campanaLista) return;
    btn.dataset.campanaLista = '1';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      revisarResurtidoCampana();
    });
  });
  actualizarIndicadoresCampana();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', inicializarCampanas);
} else {
  inicializarCampanas();
}