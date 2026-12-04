# iNeo Gestión v46 — Compatibilidad, espera, conteo con escáner, mostrador, ayuda "?"

Cambian: `index.html`, `styles.css`, `app.js`. No hay archivos nuevos. No se migra ni se borra ningún dato.
Colecciones nuevas de Firestore (se crean solas): `esperas` y `conteos`. Los productos ganan dos campos opcionales: `compat` y `compatAll`.

## 1. Compatibilidad por modelo
Menú **Compatibilidad**: escribís “iPhone 15” y ves todo lo que le sirve, separado en *con stock*, *agotado* y *universal*.
- La búsqueda es **exacta**: iPhone 15 no trae 15 Plus, 15 Pro ni 15 Pro Max (ni “Galaxy S23” trae S23 Ultra).
- Un producto le sirve a un modelo si: está en su lista **Compatible con** (nuevo campo en el producto), si una **variante** se llama como el modelo (“iPhone: 15”), o si lo dice el **nombre**. Podés poner “iPhone 15 / 15 Plus” en una sola entrada.
- Productos universales: tildá “Sirve para cualquier modelo”.
- Desde el resultado: **Vender** (abre la venta con el producto) o **Anotar en espera** si está agotado.
- También hay un filtro “Filtrar por modelo de celular” dentro de Nueva venta, y la ficha del producto muestra sus modelos.
- La pantalla lista los productos que todavía no tienen modelo cargado, para completarlos.

## 2. Lista de espera
Menú **Lista de espera**: anotás cliente + producto (o solo el modelo si no lo tenés cargado). También desde Compatibilidad, desde la venta (botón “Sin stock · Anotar…”) y desde el mostrador.
- Reparte el stock por **orden de llegada**: si entran 2 y hay 4 esperando, te marca a los 2 primeros.
- Cuando entra mercadería (compra, ajuste, conteo) aparece un aviso con a quién escribirle y el botón de WhatsApp. Además: globito en el menú y tarjeta en el Resumen.
- **Vender** carga el producto y el cliente; al confirmar la venta, el pedido pasa solo a “Ya compró”.

## 3. Inventario con escáner
Menú **Conteo con escáner**: elegís el alcance (solo lo escaneado / una categoría / todo), pasás el lector USB o la cámara y cada escaneo suma 1 (podés corregir cantidades, agregar a mano, y ver los códigos que no existen con botón “Crear producto”).
- **Ver diferencias**: sistema vs contado, faltan/sobran y su valor a costo. Copiar o descargar CSV.
- **Ajustar el stock** deja cada producto igual a lo contado y lo anota en Historial de stock (“Conteo físico”). Se aplica la *diferencia* sobre el stock actual, así que si vendiste algo mientras contabas no se pisa.
- El conteo en curso queda guardado en ese dispositivo: podés salir y seguir. Los conteos cerrados quedan en el historial.
- Cuidado con “Todo el inventario”: lo que no escaneás cuenta como 0 (hay un aviso si escaneaste poco).

## 4. Modo mostrador
Botón de la tienda arriba, en el menú, o en Ventas → **Modo mostrador**. Botones grandes, buscador siempre enfocado para el lector (sin abrir el teclado del celu), cámara que queda encendida entre una venta y la siguiente, búsqueda **por modelo de celular**, carrito con +/−, medios de pago, vuelto y descuentos rápidos. **COBRAR** registra la venta de siempre (stock, caja, reportes) y abre otra vacía. “Más opciones” abre el formulario completo.

## 5. Cámara con zoom
La cámara del escáner (venta, conteo, mostrador) tiene zoom: botones − / +, barra, atajos 1× 2× 3× y pinza con dos dedos. Usa el zoom real del celular cuando existe (Chrome/Android) y, si no (iPhone), recorta el centro de la imagen y lee solo esa parte. Recuerda el último zoom. Ahora además suena un “beep” al leer (se apaga con 🔊 en el conteo).

## 6. “?” de ayuda en todo
Campos, columnas, tarjetas, secciones, menú y botones importantes tienen un **?**: con el mouse, pasá por arriba; en el celu, tocalo. El botón de arriba (círculo con ?) los muestra u oculta (se acuerda).

## 7. Formularios sin movimiento lateral en el celu
Ventanas y formularios no se pueden arrastrar de costado (sin scroll horizontal, sin “rebote” lateral, campos de 16 px para que el iPhone no haga zoom).

## Cómo publicarlo
1. Exportá un respaldo (Configuración). 2. Subí `index.html`, `styles.css` y `app.js`. 3. `Ctrl + F5` (en el celu, cerrá y volvé a abrir la pestaña).
Para que la búsqueda por modelo ande, completá **Compatible con** en tus productos (o usá variantes con nombre de modelo).

## Qué se probó y qué no
Probado en Chromium con base Firestore simulada y celular de 360 px: búsqueda exacta por modelo, lista de espera (alta, aviso al entrar stock, venta que la cierra), conteo (escaneo USB, diferencias, ajuste, historial), mostrador (escaneo, +/−, descuento, vuelto, cobro y nueva venta), zoom de cámara con cámara de prueba, ausencia de desborde lateral en 10 formularios y los “?” (hover y toque).
**No se pudo probar:** la cámara real ni la lectura con ZXing en iPhone, WhatsApp real, ni nada contra tu Firebase real. Probalo primero con una venta y un conteo de prueba.

## Ajustes v46.1
- **Modo mostrador más chico en celular**: botones, letras y tarjetas reducidos; encabezado más corto ("Mostrador").
- **Ficha de venta**: los campos "Validez del presupuesto" y "La reserva se mantiene" quedaron escondidos en un desplegable ("Si guardás como presupuesto o reserva…"). Una venta común ya no los muestra.
- **Menú "Más funciones"**: nueva entrada al final del menú con todas las funciones secundarias. Cada una tiene un tilde "En el menú" para mostrarla u ocultarla del menú lateral (se guarda en cada dispositivo). Por defecto, Lista de espera, Compatibilidad, Conteo con escáner y Modo mostrador quedan solo en "Más funciones" (el botón de la tienda de arriba sigue abriendo el mostrador).
