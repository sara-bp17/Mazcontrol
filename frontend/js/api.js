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