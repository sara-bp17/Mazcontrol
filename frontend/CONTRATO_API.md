# Contrato frontend ↔ backend (Mazcontrol)

Todas las rutas son `/api/...`, JSON, y (salvo las marcadas *pública*) exigen `Authorization: Bearer <token>` (lo pone `llamarApi`).
Los montos llegan como **número**; las fechas de movimientos como **`AAAA-MM-DD`** (string).
Errores: `{ error: "mensaje" }` con status 400 (validación), 401 (sesión), 404, 409 (duplicado/conflicto), 503 (TiDB caído).

## Auth / negocio
- `GET  /auth/giros` *(pública)* → `["Papelería","Ferretería","Carnicería","Cafetería","Taller mecánico","Estética","Otro"]` (en JS: `await obtenerGiros()`)
- `POST /auth/registro` *(pública)* `{nombre, correo, contrasena(min 8), nombreNegocio, giro}` → 201 `{mensaje, negocioId}`; 409 si el correo ya existe
- `POST /auth/login` *(pública)* `{correo, contrasena}` → `{token, usuarioId, nombre, correo, negocioId, nombreNegocio, giro}`
- `GET  /auth/me` → `{usuarioId, nombre, correo, negocioId, nombreNegocio, giro}`
- `PUT  /auth/me` `{nombre?, correo?, nombreNegocio?, giro?, contrasenaActual?, contrasenaNueva?}` → perfil actualizado (cambiar contraseña exige `contrasenaActual`; 401 si es incorrecta; 409 correo repetido)
- Recuperación *(públicas)*: `POST /auth/recuperar/solicitar {correo}` → `POST /auth/recuperar/verificar {correo, codigo}` → `{tokenRestablecer, nombre, venceEnMin}` → `POST /auth/recuperar/restablecer {tokenRestablecer, contrasenaNueva}` → `{token, ...perfil}`

## Categorías
- `GET /categorias[?tipo=gasto|ingreso]` → `[{id, nombre, tipo}]`
- `POST /categorias {nombre, tipo}` → 201 `{id,nombre,tipo}`; 409 si ya existe (mismo nombre y tipo)
- `PUT /categorias/:id {nombre, tipo?}` → `{id,nombre,tipo}` (409 duplicada / tipo no editable si tiene movimientos)
- `DELETE /categorias/:id` → 200; 409 si tiene movimientos o productos asociados

## Movimientos (gastos e ingresos)
- `GET /movimientos[?tipo=gasto|ingreso&mes=AAAA-MM&categoriaId=]` → `[{id, tipo, monto, fecha, concepto, creado_en, categoria_id, categoria, detalles_pendientes}]` (más recientes primero)
- `GET /movimientos/:id?tipo=gasto|ingreso` → `{id,tipo,monto,fecha,concepto,categoria_id,categoria,detalles_pendientes, items:[{productoId,nombre,unidad,cantidad,tipoMovimiento,motivo}], detalles:{observaciones, ticket:{urlFoto,textoOCR,productosDetectados,confianza}}|null, detallesDisponibles:boolean, mensajeDetalles, mensajeTicket}`
  - Si MongoDB no responde: `detallesDisponibles=false`, `mensajeDetalles="Detalles no disponibles por el momento"`, `mensajeTicket="Ticket no disponible temporalmente"` (el resto del movimiento sí viene).
- `PUT /movimientos/:id?tipo=` `{monto?, fecha?, concepto?, categoriaId?, observaciones?}` → editar
- `DELETE /movimientos/:id?tipo=` → anula; si fue compra/venta revierte el stock (409 si el stock quedaría negativo)
- `POST /gastos {categoriaId, monto, fecha, concepto, observaciones?, ticket?}` → **gasto general** (categoría tipo `gasto`)
- `POST /gastos/compra {monto, fecha, categoriaId?, concepto?, items:[{productoId, cantidad}], observaciones?, ticket?}` → **compra de mercancía**, suma stock. Respuesta incluye `detallesPendientes` (true = MongoDB caído, se reintenta solo)
- `POST /ingresos {categoriaId, monto, fecha, concepto, observaciones?, ticket?}` → **otro ingreso / servicio** (categoría tipo `ingreso`)
- `POST /ingresos/venta {monto, fecha, categoriaId?, concepto?, items:[{productoId, cantidad}], observaciones?}` → **venta de productos**, descuenta stock (400 "Stock insuficiente")
- `ticket` = `{urlFoto, textoOCR, productosDetectados, confianza}` tal como lo devuelve `POST /tickets`.

## Tickets (OCR)
- `POST /tickets` multipart campo `ticket` (imagen ≤5 MB) → `{urlFoto, textoOCR, confianza, monto, fecha, productosDetectados:[{cantidad,nombre,precioUnitario,importe}], lineas}` (en JS: `await subirTicket(file)`)
- `GET /tickets/foto/:archivo` requiere sesión → en JS: `const url = await obtenerFotoTicket(ticket.urlFoto)` y usar `url` en `<img src>`.

## Productos e inventario
- `GET /productos` → `[{id, nombre, unidad, costo, precio_venta, stock_actual, stock_minimo, categoria_id, categoria, activo, campos, camposDisponibles, consumo_promedio_diario_30d, dias_stock_restantes}]`
  - `campos` = objeto clave-valor de MongoDB (ProductoExtra); si MongoDB cae: `campos === "no disponibles por ahora"` y `camposDisponibles=false`.
  - `dias_stock_restantes` = stock_actual / consumo_promedio_diario_30d (**null** si no hubo salidas en 30 días: NO inventar un consumo).
- `POST /productos {nombre, unidad, costo, precio_venta, stock_actual, stock_minimo, categoriaId?, campos?}` / `PUT /productos/:id` (mismos campos) / `DELETE /productos/:id` (desactiva)
  - `unidad` debe ser una de: `pieza, caja, kilo, metro, litro` (constante `UNIDADES` en api.js). Números no pueden ser negativos.
  - Respuesta incluye `camposPendientes` (true = los campos extra quedaron en cola por MongoDB caído).
- `POST /productos/:id/ajuste {tipo:'merma'|'ajuste', cantidad, nota?, fecha?}` → merma resta `cantidad` (>0); ajuste suma si es positiva y resta si es negativa. Sin fingir una venta.
- `GET /productos/:id/movimientos` y `GET /inventario/movimientos[?productoId=&tipo=entrada|salida&desde=&hasta=&limite=]` → `[{id, productoId, producto, unidad, tipo, cantidad, fecha, motivo(compra|venta|ajuste|merma), nota, gastoId, ingresoId}]`

## Presupuestos, alertas y reportes
- `GET /presupuestos[?mes=AAAA-MM]` → `{mes, montoMensual, gastadoMes, disponible, porcentaje|null, categorias:[{categoriaId,nombre,monto,gastado,porcentaje|null}]}` (solo gastos de ESE mes)
- `PUT /presupuestos {monto, mes?, categoriaId?}` → mismo objeto. Sin `categoriaId` = presupuesto general mensual.
- `GET /alertas` → `{hayAlertas, total, alertas:[{tipo, nivel:'aviso'|'critico', mensaje, enlace, ...}]}` (presupuesto ≥80% aviso, ≥100% crítico; stock bajo; pocos días de stock). La campana ya la consume `api.js`; no la reimplementes.
- `GET /reportes?periodo=mensual|trimestral|anual` → `{periodo, serie:[{clave,etiqueta,ingresos,gastos,balance}], gastosPorCategoria:[{categoria,total}], totales:{ingresos,gastos,balance}, presupuestoMesActual:{...igual que GET /presupuestos}}`

## Utilidades compartidas (js/api.js y js/shell.js)
`llamarApi(ruta, metodo, cuerpo, {redirigirEn401, mostrarError, cache})`, `subirTicket`, `obtenerFotoTicket`, `obtenerGiros`, `cargarPerfil`, `usuarioActual()` (`{negocioId,nombre,correo,nombreNegocio,giro}`), `cacheGuardar/cacheLeer`, `mostrarAviso`, `escaparHtml`, `formatoMoneda`, `fechaHoy()`, `UNIDADES`, `mostrarErrorTransaccion(contenedorOId, reintentarFn)`, `deshabilitarGuardado(bool)`, `MazEstado.tidbCaida`, `refrescarAlertas()`.
`shell.js` rellena solo la barra lateral (`<aside class="sidebar"></aside>`), pinta el giro real (`[data-mz-giro]`, `#negocio-giro`, `#giroNegocio`, `.giro-badge`), aplica modo oscuro, el cierre de sesión y **exige sesión**. Dispara el evento `document` `mazcontrol:perfil` con el perfil real.
