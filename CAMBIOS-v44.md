# iNeo Gestión v44 — Gastos y publicidad (Caja, Resumen y Reportes) + envío que paga el cliente

Cambian solo **3 archivos**: `index.html`, `styles.css` y `app.js`. No se borra ni se migra ningún dato.
Incluye todo lo de la v40 a la v43.

## 1. Caja: los egresos ahora tienen categoría y se descuentan de la ganancia
- Al cargar un **Egreso** aparece **Categoría del gasto**: Publicidad, Alquiler, Sueldos, Servicios e impuestos, Envíos y logística, Comisiones y packaging, Otros gastos o **Retiro / no es un gasto**. Recuerda la última que usaste (la primera vez propone Publicidad) y completa sola el concepto (lo podés cambiar: “Publicidad Instagram”, “Meta Ads”…).
- **Todo egreso cargado a mano se descuenta de la ganancia**, salvo los de categoría *Retiro / no es un gasto*. No cuentan como gasto (porque ya están en el costo): las **compras de mercadería**, los **gastos de envío de cada venta**, las devoluciones, los cobros y los préstamos.
- **Movimientos viejos sin categoría:** el sistema deduce la categoría por el concepto (si dice “Publicidad…”, “Meta/Instagram/Google/TikTok ads”, “pauta”, “campaña”… es publicidad; “alquiler”, “sueldo”, “luz/internet/impuesto”, “envío/correo”… también se reconocen). Lo que no reconoce queda como **Otros gastos** y **también se descuenta**.
- En la pantalla Caja hay un cuadro **Gastos del mes** (publicidad, otros gastos con su detalle, total y **% de las ventas**), filtros **Todos / Ingresos / Egresos / Gastos / Publicidad**, la columna **Categoría** y un botón **Editar** en los movimientos cargados a mano (cambiar monto, categoría, concepto, medio o fecha, o **Anular** el movimiento).

## 2. Resumen: ganancia neta del mes
- **Costos** = mercadería vendida + gastos de venta + **gastos de Caja** (debajo ves “Mercadería $… · Publicidad $… · Otros gastos $…”).
- **Ganancia neta** = ventas − costos − gastos (antes era “Ganancia estimada” y no descontaba la publicidad).

## 3. Reportes: gastos, ganancia neta e informe de publicidad
Bloque nuevo **Gastos y ganancia neta** (del período elegido): ganancia bruta − publicidad − otros gastos = **ganancia neta**, con el desglose por categoría.
Bloque nuevo **Publicidad**: cuánto **invertiste**, el **% de las ventas**, **ventas por cada $1 de publicidad**, **publicidad por venta** y una tabla de los **últimos 6 meses** (publicidad, ventas y % de las ventas).
La tarjeta de rentabilidad ahora muestra los gastos y la ganancia neta. **Guardar mes** ahora guarda también gastos, publicidad y ganancia neta (los meses cerrados antes quedan como estaban).

## 4. Venta: “El cliente pagó el envío”
En el cobro de la venta hay una casilla **El cliente pagó el envío** y, al marcarla, **cuánto**.
- Se **suma a lo que el cliente tiene que abonar** (total a cobrar = productos − descuento + envío). El cobro propone el total completo; si paga menos, la diferencia queda como deuda.
- **Compensa tu costo de envío en la ganancia**: si pagás $3.500 de envío y el cliente te abonó $3.000, el gasto de envío de esa venta es de $500.
- La caja registra el ingreso completo (con el envío). En una **venta en dólares**, el envío cobrado se escribe en dólares.
- Se ve en el historial (“+ envío $…”), el detalle, el comprobante impreso y se puede **editar** (campo *Envío cobrado al cliente*).
- Si se **devuelve** un producto, el envío cobrado no se reintegra (queda con vos).

## Importante antes de publicar
- **La ganancia de meses anteriores va a bajar** en el Resumen y en Reportes (ahora descuentan los gastos que ya tenías cargados en Caja). Los meses ya cerrados con “Guardar mes” no cambian.
- **Revisá Caja → filtro “Gastos”**: si algún egreso viejo no es un gasto (por ejemplo, “pago a proveedor” o “compra de mercadería” cargado a mano, o un retiro personal), pasalo a **Retiro / no es un gasto** con *Editar*; si no, se estaría descontando dos veces.

## Cómo publicarlo
1. Exportá un respaldo (Configuración).
2. Reemplazá `index.html`, `styles.css` y `app.js`.
3. Abrí con `Ctrl + F5` (en celular, cerrá y volvé a abrir la pestaña).

## Qué se probó
60 comprobaciones sobre lo nuevo (qué cuenta como gasto, categorías deducidas, Resumen, Caja, edición/anulación, Reportes y cierre mensual, envío cobrado en venta, edición, deuda, dólares, comprobante) y 23 de regresión sobre las pantallas y los flujos principales (ventas, compras en pesos y en dólares, inventario), con una base Firestore simulada.
**No se probó con tu base real de Firebase ni en un celular físico.** Después de publicar, probá cargar un egreso de publicidad y mirar el Resumen y Reportes.
