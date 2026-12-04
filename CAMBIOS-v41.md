# iNeo Gestión v41 — Inventario nuevo (más profesional y rápido)

Cambian solo **3 archivos**: `index.html`, `styles.css` y `app.js`. No se migra ni se borra ningún dato.
Incluye todo lo de la v40 (dólar, compras en USD, mayorista/minorista).

## Qué cambió

### Pantalla
- **Resumen en una sola franja**: productos, unidades, para reponer (tocándolo filtra la lista) y valor del stock (a costo y a precio de venta).
- **Una barra de búsqueda y filtros**: búsqueda sin tildes y por varias palabras (“funda negra”), chips **Todos / Para reponer / Agotados** con su cantidad, categoría, más filtros (marca, precio, costo, margen) y ordenar.
- **Lista tipo planilla**: cifras alineadas a la derecha, encabezado fijo al hacer scroll, orden tocando el encabezado (Producto, Stock, Costo, Precio, Margen).
- **Menos ruido**: ya no hay campos de texto en todas las filas ni el cartel “Stock OK” repetido. Solo se marca lo que requiere atención (stock bajo en naranja, agotado en rojo).
- **Costo en dólares** debajo del costo (si el producto lo tiene) y **margen** por producto (“—” si no cargaste el costo).
- Productos con variantes: flecha para expandir, rango de precios y stock total. “Expandir variantes” abre todos.

### Botón “Editar rápido” (el panel lateral)
Cada fila tiene el botón **⚡ Editar rápido**. Abre un panel a la derecha con todo lo que se toca seguido:
- Precio, costo, stock (con − / +) y stock mínimo, con **ganancia por unidad y margen en vivo**.
- Si tiene variantes: una fila por variante (precio, costo, stock, mínimo) y **“Aplicar a todas las variantes”**.
- Nombre, SKU, código de barras, categoría y marca.
- **Enter** pasa al campo siguiente (en el último guarda) · **Ctrl + Enter** guarda · **Ctrl + Mayús + Enter** guarda y abre el siguiente · **Esc** cierra.
- **“Guardar y siguiente”** abre el próximo producto de la lista que estás viendo (con tus filtros y orden): ideal para actualizar precios de a muchos.
- Solo guarda lo que cambiaste y avisa si cerrás con cambios sin guardar. En celular se abre como hoja desde abajo.

### Edición directa en la celda
Clic en un **stock, costo o precio** → escribís → **Enter** guarda y baja a la fila de abajo · **Tab** pasa a la celda de al lado · **Esc** cancela. Se ve el cambio al instante y se guarda en segundo plano (la celda parpadea en verde al confirmar).

### Más acciones (⋯)
Ver ficha, **editar ficha completa** (variantes, descripción, etc., el formulario de siempre), imprimir etiqueta y borrar.
Seleccionar varios (casillas) muestra una barra para **borrar seleccionados**.

### Atajos de teclado
`/` busca · `N` nuevo producto.

## Más rápido
- Dibuja 60 productos por vez y carga más solo al llegar al final (con 3.000 productos abre en ~0,1 s).
- Al guardar se actualiza solo esa fila: ya no se vuelve a dibujar toda la lista ni se recargan los datos.
- La búsqueda espera un instante a que termines de escribir y no recalcula todo en cada letra.

## Cosas que cambian (a propósito)
- **Los cambios de stock hechos desde Inventario ahora quedan en “Historial de stock”** (como “Ajuste de inventario”, con el stock antes y después). Antes no se registraban.
- Se sacó el botón “Seleccionar”: las casillas están siempre.
- Ya no se edita el precio/costo de **todas** las variantes desde la fila del producto; se hace en “Editar rápido” → “Aplicar a todas las variantes”.
- Al cambiar un costo a mano se guarda el dólar de hoy como dólar de compra (igual que en la v40).

## Cómo publicarlo
1. Exportá un respaldo (Configuración).
2. Reemplazá `index.html`, `styles.css` y `app.js`.
3. Abrí con `Ctrl + F5` (en celular, cerrá y volvé a abrir la pestaña).

## Qué se probó
180 comprobaciones automáticas (base Firestore simulada) más capturas en un Chromium real de escritorio y celular: búsqueda, filtros, orden, paginación, variantes, edición en celda (Enter/Tab/Esc/clic afuera), edición rápida (guardar, guardar y siguiente, variantes, validaciones, descartar), movimientos de stock, borrar, selección masiva, estados vacíos y rendimiento con 3.000 productos.
**No se probó con tu base real de Firebase ni en un celular físico.** Después de publicar, probá: editar un precio en la celda, abrir “Editar rápido”, cambiar el stock y mirar que aparezca en “Historial de stock”.
