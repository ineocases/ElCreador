# iNeo Gestión v42 — Moneda por producto, venta en dólares, copiar variantes y Resumen del mes

Cambian solo **3 archivos**: `index.html`, `styles.css` y `app.js`. No se borra ningún dato.
Incluye todo lo de la v40 y la v41.

## 1. Cada producto se configura en pesos o en dólares
En **Editar rápido**, en la **ficha completa** (campos “Precio en” y “Costo en”) y en la **tabla** (clic en la cifra) elegís la moneda del **precio** y del **costo** por separado: **ARS** (por defecto) o **USD**.

| Si lo configurás en… | Qué hace el sistema |
|---|---|
| **Precio en USD** | Guardás el precio en dólares. El **precio nuevo en pesos** es ese precio × el dólar de hoy y **se actualiza solo** cada día. |
| **Costo en USD** | Guardás el costo en dólares. Muestra **cuántos pesos gastaste** (al dólar del día de la compra) y **cuánto costaría hoy** (al dólar de hoy). |
| **Pesos** | Todo queda como antes. No se calcula ni se muestra nada en dólares. |

- En la tabla de Inventario, un producto en USD muestra el monto en pesos y debajo el monto en dólares (y en el costo, “hoy $…”). En **Editar rápido** aparece un cuadro verde con la conversión del día.
- Al cambiar la moneda en el panel o en el formulario, los números se **convierten con el dólar de hoy**; si volvés a la moneda original, vuelve el valor exacto de antes.
- En una **compra en USD** el producto queda con costo en USD (y los pesos gastados al dólar de esa compra). Una **compra en pesos** deja el costo en pesos. Eliminar una compra restaura la configuración anterior.
- La **importación de CSV/Tienda Nube** no pisa los precios y costos de los productos que configuraste en dólares.
- Sin cotización del dólar no deja guardar en USD (avisa y podés cargarla a mano desde el botón del dólar).

## 2. Ya no aparece dólar donde no lo configuraste
- Antes, cualquier costo cargado a mano o comprado en pesos se mostraba también en dólares. Ahora **solo se ve dólar en lo que está configurado en USD**.
- Una compra en pesos no pide ni guarda el dólar (el campo “Dólar de la compra” solo aparece si elegís USD).
- En la venta, el campo “Dólar de la venta” y el panel “Resultado frente al dólar” aparecen **solo** si vendés en dólares o si algún producto del carrito tiene costo en USD. Lo mismo para la columna “Ganancia vs dólar” del historial, el detalle de la venta y el bloque de Reportes.

> **Importante (datos de la v40/v41):** los productos que ya estaban guardados con dólares **no tenían marcada la moneda**, así que ahora aparecen **en pesos** (con su costo en pesos intacto). Si alguno realmente lo comprás en dólares, abrí **Editar rápido** y pasalo a USD (el sistema convierte con el dólar de hoy; desde la próxima compra en USD queda solo).

## 3. Vender en dólares
En la venta hay un campo nuevo **Moneda de la venta**: Pesos o Dólares.
- En USD escribís los **precios, el descuento y el cobro en dólares**; el carrito y el total se ven en USD con los pesos debajo (“Equivale a $…”). Un producto en USD propone su precio en dólares; uno en pesos propone el precio convertido.
- Se guarda el dólar de la venta, los dólares y los pesos equivalentes. La **caja, las deudas y los reportes siguen en pesos** (al dólar de la venta) y la caja anota también los US$.
- Si cobrás una parte, el saldo queda como deuda en pesos.
- Se ve en el historial (total en US$), en el detalle (“Cobrado en dólares”) y se puede editar: al editar, los montos se cambian en pesos y los dólares se recalculan con el dólar de la venta.

## 4. Copiar y pegar variantes
En la **ficha del producto** hay botones **Copiar variantes** y **Solo con stock**: copian una variante por línea, con el stock al final cuando es más de 1:
```
iPhone: 11
iPhone: 11 Pro x2
```
(stock 1 no lleva “x”; stock 0 se copia como “x0”). También en el menú **⋯** del inventario.
En el **formulario del producto**, en Variantes:
- **Pegar lista**: pegás líneas con ese formato (“x2” = stock 2; sin “x” = 1) y se crean las variantes con el precio y el costo que ya cargaste. Las que ya existen se omiten.
- **Copiar lista**: copia las variantes que tenés cargadas.
- **Copiar de otro producto**: trae las variantes de otro producto (con stock 0, o con su stock si lo marcás).
Además, el formulario ya no pierde los atributos de las variantes al guardar.

## 5. Resumen: solo este mes
La pantalla **Resumen** muestra únicamente el **mes en curso**: ventas netas, costos, ganancia, **caja del mes**, el gráfico (un día por cada día del mes), últimas ventas y más vendidos. Dice de qué mes es arriba.
Lo que es “foto de hoy” no se recorta por mes: **deudas de clientes** (total a hoy), **valor del stock** y **para reponer**. Para otros meses o períodos usá Reportes.

## Cómo publicarlo
1. Exportá un respaldo (Configuración).
2. Reemplazá `index.html`, `styles.css` y `app.js`.
3. Abrí con `Ctrl + F5` (en celular, cerrá y volvé a abrir la pestaña).

## Qué se probó
263 comprobaciones automáticas con una base Firestore simulada (productos en USD y en pesos, repreciado al cambiar el dólar, edición en celda y en el panel, formulario, compras, ventas en dólares con cobro parcial y edición, copiar/pegar variantes, Resumen del mes) y capturas en un Chromium real.
**No se probó con tu base real de Firebase, con las APIs reales de cotización ni en un celular físico.** Después de publicar conviene probar: pasar un producto a USD, vender uno en dólares y mirar el Resumen.
