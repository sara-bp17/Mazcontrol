/* =====================================================================
   Mazcontrol · estructura compartida de TODAS las páginas internas
   Un solo lugar para: barra lateral, giro real del negocio (TiDB), campana,
   modo oscuro, cierre de sesión y exigir sesión.
   Uso en cada página:  <script src="../js/api.js"></script>
                        <script src="../js/shell.js"></script>
   y en el HTML:        <aside class="sidebar"></aside>  (se rellena sola)
   Páginas públicas (login, registro, recuperar): <body data-publica>
   ===================================================================== */
(function () {
  'use strict';

  const DARK_MODE_KEY = 'mazcontrol_dark_mode';
  const MENU = [{"href": "inicio.html", "etiqueta": "Inicio", "svg": "<svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"/><polyline points=\"9 22 9 12 15 12 15 22\"/></svg>"}, {"href": "registrar_gasto.html", "etiqueta": "Registrar gasto", "svg": "<svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 8v8\"/><path d=\"m8 12 4 4 4-4\"/></svg>"}, {"href": "RegistrarIngreso.html", "etiqueta": "Registrar ingreso", "svg": "<svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 16V8\"/><path d=\"m8 12 4-4 4 4\"/></svg>"}, {"href": "inventario.html", "etiqueta": "Inventario", "svg": "<svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z\"/></svg>"}, {"href": "Historial.html", "etiqueta": "Historial", "svg": "<svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><polyline points=\"12 6 12 12 16 14\"/></svg>"}, {"href": "categorias.html", "etiqueta": "Categorías", "svg": "<svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect width=\"7\" height=\"7\" x=\"3\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"14\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"14\" y=\"14\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"3\" y=\"14\" rx=\"1\"/></svg>"}, {"href": "presupuestos.html", "etiqueta": "Presupuestos", "svg": "<svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect width=\"20\" height=\"14\" x=\"2\" y=\"5\" rx=\"2\"/><line x1=\"2\" x2=\"22\" y1=\"10\" y2=\"10\"/></svg>"}, {"href": "reportes.html", "etiqueta": "Reportes", "svg": "<svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"18\" x2=\"18\" y1=\"20\" y2=\"10\"/><line x1=\"12\" x2=\"12\" y1=\"20\" y2=\"4\"/><line x1=\"6\" x2=\"6\" y1=\"20\" y2=\"14\"/></svg>"}, {"href": "configuracion.html", "etiqueta": "Configuración", "svg": "<svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z\"/></svg>"}];
  const SALIR = {"href": "login.html", "etiqueta": "Cerrar sesión", "svg": "<svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4\"/><polyline points=\"16 17 21 12 16 7\"/><line x1=\"21\" x2=\"9\" y1=\"12\" y2=\"12\"/></svg>"};

  function pagina() {
    return decodeURIComponent(window.location.pathname.split('/').pop() || 'inicio.html');
  }

  // ---- Modo oscuro (compartido, sincronizado entre pestañas) ----
  function aplicarModoOscuro(activo) {
    document.body.classList.toggle('dark-mode', Boolean(activo));
  }
  window.aplicarModoOscuro = window.aplicarModoOscuro || aplicarModoOscuro;
  window.DARK_MODE_KEY = DARK_MODE_KEY;

  // ---- Barra lateral ----
  function htmlSidebar() {
    const actual = pagina();
    // movimientos_categoria y detalle-movimiento cuelgan de Historial / Categorías
    const alias = { 'detalle-movimiento.html': 'Historial.html', 'movimientos_categoria.html': 'categorias.html' };
    const activa = alias[actual] || actual;
    const items = MENU.map((m) => {
      const esActiva = m.href === activa;
      return '<a href="' + m.href + '"' + (esActiva ? ' class="active" aria-current="page"' : '') + '>' +
        '<span class="nav-icon">' + m.svg + '</span><span class="nav-label">' + m.etiqueta + '</span></a>';
    }).join('');
    return '<div class="brand"><div class="brand-icon" aria-hidden="true"><span></span><span></span><span></span></div>' +
      '<span class="brand-name">Mazcontrol</span></div>' +
      '<nav class="nav" aria-label="Menú principal">' + items + '</nav>' +
      '<div class="logout"><a href="login.html" id="btnCerrarSesion"><span class="nav-icon">' + SALIR.svg +
      '</span><span class="logout-label">' + SALIR.etiqueta + '</span></a></div>';
  }

  function montarSidebar() {
    const aside = document.querySelector('aside.sidebar');
    if (!aside) return;
    aside.innerHTML = htmlSidebar();
    const salir = document.getElementById('btnCerrarSesion');
    if (salir) {
      salir.addEventListener('click', function (e) {
        e.preventDefault();
        cerrarSesion('login.html');
      });
    }
  }

  // ---- Giro real del negocio en la barra superior ----
  function textoGiro(giro) { return giro ? 'Giro: ' + giro : 'Giro: —'; }

  function pintarGiro(giro) {
    // Los <select> que simulaban cambiar de giro se reemplazan por una etiqueta con el giro real
    document.querySelectorAll('.business-select, .giro-pill').forEach((el) => {
      const chip = document.createElement('div');
      chip.className = 'giro';
      chip.setAttribute('data-mz-giro', '');
      chip.style.cssText = 'display:inline-flex;align-items:center;padding:6px 14px;border-radius:999px;font-weight:600;font-size:13px;background:rgba(37,99,235,.1);color:#2563eb';
      el.replaceWith(chip);
    });
    document.querySelectorAll('#negocio-giro, #notifGiroText').forEach((el) => { el.textContent = giro || '—'; });
    document.querySelectorAll('[data-mz-giro], #giroNegocio, .giro-badge, .giro:not(:has(span))').forEach((el) => {
      el.textContent = textoGiro(giro);
    });
  }

  async function iniciarGiro() {
    const perfil = usuarioActual();
    pintarGiro(perfil.giro);
    try {
      const real = await cargarPerfil(); // giro y negocio reales desde TiDB
      pintarGiro(real.giro);
      document.dispatchEvent(new CustomEvent('mazcontrol:perfil', { detail: real }));
    } catch (_) { /* sin conexión: se queda con el último perfil conocido */ }
  }

  document.addEventListener('DOMContentLoaded', function () {
    aplicarModoOscuro(localStorage.getItem(DARK_MODE_KEY) === 'true');
    window.addEventListener('storage', (e) => { if (e.key === DARK_MODE_KEY) aplicarModoOscuro(e.newValue === 'true'); });

    if (document.body.hasAttribute('data-publica')) return;
    if (!exigirSesion('login.html')) return;

    montarSidebar();
    pintarGiro(usuarioActual().giro);
    if (typeof inicializarCampanas === 'function') inicializarCampanas();
    iniciarGiro();
  });
})();
