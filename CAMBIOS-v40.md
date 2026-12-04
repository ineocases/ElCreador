# iNeo Gestión v40 — Dólar, costos en USD y venta mayorista/minorista

Cambian solo **3 archivos**: `index.html`, `styles.css` y `app.js`.
No se borra ni se migra ningún dato: los productos, ventas y compras anteriores se siguen leyendo igual.
Se agrega un único documento nuevo en Firebase (`configuracion/dolar`) donde se guarda la cotización.

## Qué hay de nuevo

### 1. Dólar que se actualiza solo
- Arriba a la derecha hay un botón con el dólar de hoy (ej. **Blue $1.500**). Tocándolo se abre la ventana del dólar.
- Se actualiza solo: al abrir la app, al volver a ella, al recuperar internet y cada media hora si queda abierta. Una vez por día completa también los días que faltan desde tu operación más antigua (así cada compra/venta tiene el dólar de su fecha aunque ese día no hayas abierto la app).
- Fuentes: DolarApi.com (cotización de hoy) y ArgentinaDatos (historial). Se usa el valor de **venta**.
- Tipo de dólar: **Blue** (por defecto), Oficial, MEP, CCL, Mayorista o Cripto. Se cambia desde la ventana del dólar. Cambiarlo afecta solo a las operaciones nuevas.
- Si no hay internet o falla la API, el botón se pone amarillo y podés **cargar la cotización a mano** (queda guardada y no se pisa sola).
- Fines de semana y feriados: se usa la última cotización anterior conocida.

### 2. Compras a proveedores en dólares
- En **Nueva compra** (y al editarla) hay dos campos nuevos: **Moneda de la compra** (Pesos / Dólares) y **Dólar de la compra** (se completa solo según la fecha, y lo podés cambiar).
- En USD cargás el costo en dólares y el sistema lo convierte a pesos con el dólar de esa compra. Stock, caja y costos siguen en pesos; en la caja queda anotado también el equivalente en USD.
- En pesos, el sistema calcula igual el equivalente en dólares para poder comparar.
- Los gastos de viaje/envío/otros siguen en pesos y se reparten en el costo real como antes.

### 3. ¿Cuánto lo pagué y gano contra el dólar?
Cada producto guarda su costo en pesos **y en dólares** (con el dólar de cuando se compró).
Al vender se ve el panel **“Resultado frente al dólar”**:

| Concepto | Qué significa |
|---|---|
| Pagaste (costo histórico) | Lo que te costó, en pesos de cuando lo compraste |
| Reponerlo hoy | Costo en USD × dólar de la venta: lo que te costaría volver a comprarlo |
| Ganancia en pesos | Precio − lo que pagaste − gastos (la de siempre) |
| **Ganancia ajustada al dólar** | Precio − costo de reposición − gastos |
| Ganancia en dólares | Lo que ganaste medido en USD |

Ejemplo: comprás a $1.500 con el dólar a 1.500 (US$ 1) y vendés a $3.000 con el dólar a 1.600:
ganancia en pesos $1.500, **ajustada al dólar $1.400** (reponerlo ya te cuesta $1.600).
El panel avisa “Ganás en pesos, pero perdés contra el dólar” cuando el dólar subió más de lo que ganaste.

Además se ve en: **Historial de ventas** (columna “Ganancia vs dólar”), **detalle de venta** (dólar de compra → venta por producto), **Resumen**, **Reportes** (efecto del dólar en el período) y la **ficha del producto** (costo en USD y cuánto cuesta reponerlo hoy).

### 4. Venta mayorista o minorista
- Al vender elegís **Tipo de venta** (Minorista por defecto). Se puede cambiar editando la venta.
- Aparece en el historial y en el detalle, y los **Reportes** tienen el bloque **Mayorista vs minorista** (ventas, ganancia y margen).
- Las ventas anteriores quedan como “Sin clasificar” (podés editarlas una por una).
- El precio sigue siendo el de siempre y es editable por línea; no hay (todavía) un precio mayorista por producto.

## Cosas que conviene saber
- **Datos viejos:** las compras y ventas anteriores a esta versión no tienen dólar de compra. En esos casos el sistema no inventa nada: se cuentan sin ajuste y los reportes avisan cuántas líneas son. Desde tu próxima compra, todo queda con dólar.
- **Costo cargado a mano:** si cambiás el costo de un producto a mano (ficha, edición rápida o CSV), se toma el **dólar de hoy** como dólar de compra. Si no cambiás el costo, se conserva el que ya tenía.
- **Eliminar una compra** restaura también el costo en USD anterior del producto.
- Si una compra en USD no tiene dólar cargado, no deja agregar productos (para no calcular costos mal).

## Cómo publicarlo
1. En **Configuración → Exportar respaldo** guardá el JSON (como siempre).
2. Reemplazá en tu hosting `index.html`, `styles.css` y `app.js` (el resto queda igual).
3. Abrí la app con `Ctrl + F5` (en celular, cerrá y volvé a abrir la pestaña).
4. Verificá que arriba a la derecha aparezca el dólar de hoy. Si aparece “—” en amarillo, tocá el botón y mirá el aviso.

## Qué se probó
Pruebas automáticas con una base Firestore simulada (98 comprobaciones): arranque y dólar automático, compra en USD y en pesos (producto simple y con variantes), venta mayorista con el ejemplo 1500 → 1600, ganancia negativa contra el dólar, edición/eliminación de compras, edición de ventas, edición rápida de inventario, importación CSV, reparación de stock, ventas viejas sin datos, y API caída o sin internet.
**No se probó contra las APIs reales de cotización ni en un navegador real** (no hay acceso desde donde se desarrolló): se simularon sus respuestas. Por eso el paso 4 de arriba es importante.
