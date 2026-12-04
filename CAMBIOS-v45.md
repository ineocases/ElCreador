# iNeo Gestión v45 — Canales, pedidos, stock inteligente, cobros y presupuestos

Cambian estos archivos: `index.html`, `styles.css`, `app.js`. Son nuevos: `presupuesto.html` y `api/mp-link.js` (y `CONFIGURAR-MERCADOPAGO.md`).
No se borra ni se migra ningún dato. Las colecciones nuevas de Firestore (`pedidos`, `reservas`, `presupuestos`) se crean solas. Incluye todo lo de la v44.

## 1. Ventas por canal
En **Nueva venta** hay un campo **Canal de venta** (Instagram, WhatsApp, Tienda Nube, Local, Mercado Libre, Recomendado, Otro). También se cambia en *Editar venta*.
**Reportes → Ventas por canal**: ventas, % del total, operaciones, ticket promedio, ganancia y margen de cada canal. Las ventas viejas aparecen como “Sin especificar”.

## 2. Pedidos y seguimiento (envíos)
En **Nueva venta → Entrega** elegís *Envío* (transporte, N° de seguimiento, dirección) o *Retira después por el local*. Se crea un pedido.
Pantalla **Pedidos**: Preparando → Despachado (o “Listo para retirar”) → Entregado, con botón de **WhatsApp** que arma el aviso al cliente (con el seguimiento).
**Envío cobrado vs. costo real:** cada pedido muestra lo que cobraste, lo que te costó y la diferencia. Al despachar podés cargar el **costo real** y se corrige solo en la venta, en la caja y en la ganancia. Si anulás la venta, el pedido se cancela.

## 3. Reposición inteligente
Pantalla **Reposición**: mira cuánto vendés por día (últimos 30 días) y cuánto tarda en llegarte un pedido. Marca **Pedir ya**, **Pedir pronto**, **Stock bajo** y **Sin movimiento** (mercadería parada, con su valor a costo), y sugiere **cuántas unidades pedir**. Los dos plazos (días de entrega y días de venta que querés cubrir) se configuran arriba; empiezan en 15 y 45.
Botón **Copiar lista para pedir**. El Resumen muestra las alertas y el menú muestra un globito rojo con los productos urgentes.

## 4. Cobro dividido
En **Nueva venta** tildá *Dividir el cobro en varios medios*: cargás por ejemplo $20.000 en efectivo y el resto se completa solo en transferencia. **La caja registra un ingreso por cada medio**, y Reportes → Medios de pago reparte bien. Se puede editar en *Editar venta*. Al anular se devuelve a cada medio.

## 5. Venta rápida con lector de códigos
- **Lector USB:** en el buscador de la venta, cada escaneo suma 1 unidad al carrito (por código de barras o SKU). Si el foco se perdió, lo que “escribe” el lector igual llega al buscador.
- **Cámara del celu:** botón *Escanear con la cámara* (lee varios códigos seguidos).
- En **Ventas** hay un botón **Venta rápida (escáner)** que abre todo listo para escanear.

## 6. Presupuestos
Armá el carrito y tocá **Guardar como presupuesto** (no toca stock ni caja). Te da un **link** para el cliente (`presupuesto.html`), botón de **WhatsApp** y **PDF / Imprimir**. En **Presupuestos** ves los pendientes, vencidos y aceptados, y **Convertir en venta** carga todo con los precios pactados.

## 7. Señas y reservas
**Reservar con seña** (desde Nueva venta, o “+ Nueva reserva”): elegís cliente, cargás la seña en *Pago recibido*, y los productos **salen del stock disponible**; la seña entra a caja. En **Señas y reservas**: *+ Seña*, *WhatsApp*, *Cancelar* (devuelve el stock y elegís si devolvés la seña o te la quedás) y **Completar venta**, que cobra solo el saldo sin volver a descontar stock.

## 8. WhatsApp
Ticket de venta (botón en el detalle, o al terminar la venta si tildás *Ofrecerme enviar el ticket*), avisos de pedido, presupuestos y recordatorios de deuda. Si el cliente no tiene teléfono, WhatsApp te deja elegir el contacto. Los teléfonos se arreglan solos (11 5555-1234, 011 15 5555-1234, +54 9…).

## 9. Vencimientos y cuotas
Cada deuda puede tener **fecha de vencimiento** (al cargarla, en la venta con saldo, o con el botón *Vencimiento* en Fiados). Fiados muestra *Vencida hace X días* y un botón **Recordar** por WhatsApp (“Hola Juan, te quedan $15.000 de tu compra del 12/11…”).
**Cuotas:** en una venta con saldo tildá *Pagar el saldo en cuotas* (2 a 12, semanal / quincenal / mensual). Al cobrar, el pago se aplica a la cuota que corresponde y el vencimiento pasa a la siguiente. El Resumen y el menú avisan lo vencido o por vencer.

## 10. Mercado Pago: link y QR
Botón **Mercado Pago: link / QR** en la venta. Con el token cargado en el hosting genera un **link con el monto exacto** y su QR. Sin token muestra tu **alias** para transferir. Ver `CONFIGURAR-MERCADOPAGO.md`.

## Arreglos
- Al editar una venta con gastos en caja, el ingreso y el gasto podían pisarse entre sí. Ahora la caja de la venta se maneja por separado.

## Cómo publicarlo
1. Exportá un respaldo (Configuración).
2. Subí todos los archivos (incluidos `presupuesto.html` y la carpeta `api/`).
3. Abrí con `Ctrl + F5` (en el celular, cerrá y volvé a abrir la pestaña).

## Qué se probó y qué no
Se probó en un navegador real (Chromium) con una base Firestore simulada: escaneo USB, cobro dividido (venta, edición, anulación, devolución), canal, pedidos y costo real de envío, presupuesto (guardar, link público, convertir en venta), reservas (seña, seña extra, completar, anular, cancelar con devolución), cuotas y vencimientos, recordatorios, reposición, reportes, Resumen y el panel de Mercado Pago sin token.
**No se pudo probar:** la cámara del celu, la creación real del link de Mercado Pago (necesita tu token), la apertura real de WhatsApp, ni nada contra tu base real de Firebase. Probalo primero con una venta de prueba.
