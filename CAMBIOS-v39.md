# iNeo Gestión v39 — Qué cambió y cómo publicarlo

Esta versión **no cambia la estructura de Firebase** ni las reglas, ni borra ni migra datos.
Los documentos de `productos`, `ventas`, `compras`, `deudas`, `movimientosCaja`, etc. se leen y escriben con el mismo formato de antes.

## 1. Cómo probarlo en tu computadora

1. Descomprimí el ZIP.
2. Abrí una terminal en la carpeta y ejecutá: `python -m http.server 5500`
3. Entrá a `http://localhost:5500`

> ⚠️ **Importante:** la prueba local usa tu base de datos **real** de Firebase. Antes de probar, entrá a **Configuración → Exportar respaldo** y guardá el archivo JSON.
> Para probar sin riesgo, hacé las pruebas con un producto y un cliente de prueba y anulá la venta después.

## 2. Cómo publicarlo sin perder datos

Los datos viven en Firebase, no en los archivos. Publicar solo reemplaza el "programa":

1. Hacé el respaldo (arriba).
2. Reemplazá en tu hosting (Vercel / GitHub) estos archivos: `index.html`, `styles.css`, `app.js`.
   `api/`, `vercel.json`, `firestore.rules` y la configuración de Firebase quedan **igual**.
3. Abrí la app y presioná `Ctrl + F5` (en celular: cerrá y volvé a abrir la pestaña) para que cargue la versión nueva.

Si algo no te convence, volvés a subir los 3 archivos de tu versión anterior y todo queda como antes.

## 3. Problemas que se corrigieron (datos y errores)

| Problema encontrado | Qué pasaba | Cómo quedó |
|---|---|---|
| Cobro de deuda, pago de préstamo | Si se hacía doble clic se registraba **dos veces el ingreso/egreso de caja**. Además deuda y caja se guardaban por separado (podía quedar uno sin el otro). | Se guardan juntos o no se guarda nada, leyendo el saldo real de Firebase. Un solo clic cuenta. |
| Anular venta / eliminar compra | Un doble clic podía **devolver el stock dos veces**. | Se verifica en Firebase que siga activa antes de anular. |
| Devolución de producto | Un doble envío podía devolver **más unidades de las vendidas**. | Se revalida la cantidad disponible dentro de la operación. |
| Alta de producto, cliente, proveedor, compra, préstamo, movimiento de caja | Sin protección contra doble clic (duplicados). | Botón bloqueado con "Guardando…" y protección interna. |
| Importar CSV / Tienda Nube | Al actualizar un producto existente, **el costo se ponía en 0** si el CSV no traía costo, y las variantes podían cambiar de ID. | Se conservan costo, código de barras, stock mínimo e IDs de variantes. Pide confirmación antes. |
| Fecha por defecto | Usaba la hora UTC: **después de las 21:00 (Argentina) las ventas se guardaban con la fecha del día siguiente**, y a fin de mes caían en el mes equivocado. | Usa la fecha local de tu dispositivo. |
| Botón "Confirmar venta" | En celular podía confirmar al hacer scroll sobre el botón (eventos táctiles duplicados), y el HTML tenía un `</div>` de más que sacaba el botón del formulario. | Un solo evento de clic y HTML corregido. |
| Editar compra | Error interno al elegir producto en el editor de compras. | Corregido. |
| Edición rápida de inventario | Podía pisar el stock vendido desde otro dispositivo. | Lee el producto actual y cambia solo el campo editado. |
| Sin internet | Los botones quedaban esperando y luego podía guardarse todo junto al reconectar. | Si no hay conexión, avisa y **no intenta guardar**. |
| Ventanas | Cerraban con un clic en el fondo o `Esc`, perdiendo lo cargado. | Si hay datos sin guardar, preguntan antes de cerrar. |

## 4. Diseño y celular

- Un solo sistema de diseño (colores, bordes, sombras, tamaños). `styles.css` pasó de 41 reglas responsive y 68 `!important` encadenados a **10 reglas responsive y 5 `!important`**.
- **Menú lateral:** se contrae/expande con un botón (recuerda el estado), muestra tooltips al contraerse y en celular es un panel deslizable con fondo oscuro.
- **Celular:** sin scroll horizontal, ventanas a pantalla casi completa con botones fijos abajo, campos de 16 px (el navegador ya no hace zoom solo), el zoom del navegador ya no está bloqueado.
- **Tablas:** en celular se convierten en tarjetas con el nombre de cada dato. El inventario muestra precio, costo y stock editables por producto.
- **Inventario grande:** muestra de a 100 productos ("Mostrar más") y la búsqueda espera un instante mientras escribís.
- **Resumen:** 6 indicadores bien diferenciados (ventas netas, costos, ganancia estimada, saldo de caja, deudas, valor del stock), gráfico de los últimos 14 días y accesos rápidos. Los cálculos son **los mismos de antes**.
- Íconos SVG consistentes; se quitaron emojis y la campana/usuario decorativos que no hacían nada.
- Confirmaciones propias (en lugar de los cuadros del navegador) y mensajes de error que explican qué hacer.

## 5. Rendimiento (lo que se verificó en el código)

- Después de cada operación se vuelven a pedir solo las colecciones afectadas (antes se pedían las 11).
- `tiendaNubeSnapshot` y `reportesMensuales` se piden solo al abrir Reportes o Stock vs Tienda Nube.
- Las agrupaciones de ventas se calculan una vez por carga (antes se repetían en cada fila de clientes y reportes).
- Se eliminó código viejo que ya no se usaba (versiones anteriores de Inventario, Clientes, Proveedores, Reportes).
- Se eliminó un listener que se acumulaba cada vez que se abría "Nueva venta".

No medí tiempos reales de carga con tu base de datos; la mejora concreta es la cantidad de lecturas a Firestore por operación.

## 6. Problemas detectados que NO modifiqué (necesitan tu decisión)

1. **Reglas de Firestore abiertas** (`allow read, write: if true`). Cualquier persona que conozca la configuración de tu proyecto podría leer o borrar los datos. Resolverlo requiere agregar inicio de sesión (Firebase Auth). No lo hice porque pediste no tocar las reglas.
2. **Devolución en ventas con varios productos y pago parcial:** el reintegro de caja se calcula comparando el pago total de la venta con el total *de esa línea*, por lo que puede devolver de caja más de lo que se cobró. En ventas pagadas completas o de un solo producto es correcto. No lo cambié porque modifica un cálculo de caja.
3. **Anular una venta con cobros de deuda posteriores:** se revierte lo cobrado al momento de la venta, pero los cobros posteriores de esa deuda quedan en caja.
4. **Edición rápida de stock en Inventario** no genera un movimiento en "Historial de stock" (es el comportamiento original).
5. **Importar CSV** no registra movimientos de stock, y las variantes que ya no vienen en el CSV se descartan del producto.
6. **Sincronizar "Stock vs Tienda Nube"** borra y reemplaza la copia anterior de `tiendaNubeSnapshot` (es solo una copia de comparación, no tus productos).
7. **Número de venta correlativo** se calcula en el navegador: si dos dispositivos venden al mismo instante podrían repetir número.
8. En el menú ya no existen los botones de **borrar cliente / proveedor** en la vista actual (ya no estaban desde la V14); la protección contra borrar clientes con deuda quedó lista por si se vuelven a agregar.

## 7. Qué pruebas se ejecutaron (y cuáles no)

**Ejecutadas (automáticas, con una base Firestore simulada que replica las reglas reales de Firebase):**
- Las 14 pantallas se dibujan sin errores.
- Venta (con triple clic), venta con deuda y variante, cobro de deuda, devolución, anulación, compra, edición de compra, pago de préstamo: **cada operación se registra una sola vez** y el stock/caja quedan correctos (28 comprobaciones).
- Validaciones, sin conexión, cierre con datos sin guardar, importación segura, fecha local, mensajes de error, paginación de inventario, alta de producto/cliente con triple envío (17 comprobaciones).
- Revisión visual en Chromium real a 390 px (celular), 768 px (tablet) y 1440 px (PC): ninguna pantalla tiene scroll horizontal ni elementos fuera de pantalla; el botón Confirmar venta siempre es visible.

**No ejecutadas:**
- Pruebas contra tu Firebase real ni con tus datos reales.
- Navegadores reales de iPhone/Safari y Android (probé con Chromium móvil emulado). Conviene que pruebes el teclado en tu celular.
- Impresión de comprobantes, lector de código de barras, sincronización de fotos de Tienda Nube y el importador con un CSV real (la lógica de fusión sí se probó por separado).
- Accesibilidad con lector de pantalla (se agregaron etiquetas, foco visible, navegación por teclado y `Esc`, pero no se auditó con un lector).

## 8. Archivos modificados

| Archivo | Estado |
|---|---|
| `index.html` | Reescrito (menú, íconos, accesibilidad, viewport que permite zoom). |
| `styles.css` | Reescrito desde cero. |
| `app.js` | Modificado (misma lógica comercial; operaciones críticas reforzadas, vistas de resumen/ventas, navegación, importación). |
| `README.txt`, `CAMBIOS-v39.md` | Documentación. |
| `api/`, `vercel.json`, `firestore.rules`, `firebase-setup.txt`, `CONFIGURAR-TIENDANUBE-FOTOS.md` | Sin cambios. |
