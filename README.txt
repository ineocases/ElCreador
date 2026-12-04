iNeo Gestión v46
================
Novedades v46: compatibilidad por modelo de celular, lista de espera, inventario con escáner, modo mostrador, cámara con zoom, ayuda "?" y formularios sin movimiento lateral. Leé CAMBIOS-v46.md.

v45
---
Novedades v45: canal de venta, pedidos, reposición inteligente, cobro dividido, escáner, presupuestos, reservas, WhatsApp, cuotas y Mercado Pago. Leé CAMBIOS-v45.md.

v44
---
Novedades v44: gastos y publicidad en Caja, ganancia neta y envío que paga el cliente. Leé CAMBIOS-v44.md.

v43
---
Novedades v43: fotos en los productos (subir, arrastrar, pegar o link). Leé CAMBIOS-v43.md.

v42
---
Novedades v42: moneda por producto (ARS/USD), venta en dólares, copiar/pegar variantes y Resumen del mes. Leé CAMBIOS-v42.md.

v41
---
Novedades v41: inventario rediseñado, botón "Editar rápido" y edición directa en la tabla. Leé CAMBIOS-v41.md.

v40
---
Novedades v40: dólar automático, compras en dólares, ganancia contra el dólar y venta mayorista/minorista. Leé CAMBIOS-v40.md.

v39
---
Versión de mejora integral (diseño, responsive, seguridad de operaciones y rendimiento).
Lee CAMBIOS-v39.md: explica qué cambió, cómo probarlo, cómo publicarlo sin perder datos y qué problemas quedan pendientes.
No cambia la estructura de Firebase, las reglas ni la configuración del proyecto.

---------------------------------------------------------------------
(Historial de versiones anteriores)
---------------------------------------------------------------------

iNeo Gestión v9 — Gestión comercial completa

Incluye:
- Dashboard visual con ventas, ganancia bruta, caja, deuda, stock, más vendidos y reposición.
- Nueva venta visual con múltiples productos/variantes.
- Precio editable por línea sin cambiar el inventario.
- Descuentos por monto o porcentaje.
- Cobro total o parcial; el saldo queda como deuda.
- Creación de cliente desde la venta.
- Número de venta correlativo y detalle agrupado.
- Historial de ventas con búsqueda, detalle, anulación e impresión.
- Anulación de venta: restaura stock, revierte caja y deuda.
- Devoluciones parciales: restaura stock y ajusta caja/deuda.
- Costo histórico por línea de venta: los reportes futuros no dependen del costo actual del inventario.
- Backfill automático para ventas antiguas que no tenían costAtSale (toma el costo disponible al momento de actualizar la app).
- Clientes con ficha, compras, total comprado y deuda.
- Cobros parciales de deudas.
- Inventario con búsqueda y filtros por categoría, marca, precio, costo, margen y stock.
- Precio del producto aplicable a todas las variantes o edición individual por variante.
- Variantes contraíbles/expandibles y selección múltiple para borrar.
- Compras con múltiples productos/variantes en una sola operación.
- Historial de compras agrupado.
- Historial de stock con ventas, compras, devoluciones y anulaciones.
- Reportes por 7/30/90/365 días con ventas, costos históricos, ganancia, margen, ticket promedio, pagos, categorías, más vendidos y reposición.
- Caja, proveedores, importación Tienda Nube/CSV y respaldos JSON.

Firebase:
Proyecto configurado: gestion-366bf

IMPORTANTE:
Esta versión no usa Firebase Auth. Para uso personal se espera una regla de Firestore que permita lectura/escritura según la configuración del proyecto. Si las reglas exigen autenticación, la aplicación no podrá cargar datos.

V14 — Integración completa
- Código de barras Code 128 con búsqueda y etiquetas.
- Ficha de producto sin fotos.
- Reportes visuales.
- Proveedores con métricas e historial.
- Clientes con métricas y productos frecuentes.
- Devoluciones con reintegro, saldo a favor o reducción de deuda.
- Diseño responsive mejorado para celular/tablet/PC.
- Mantiene Firebase y colecciones existentes.


V30: Confirmar venta reforzado con handler global y window.__ineoConfirmSale para evitar fallos de listeners externos/nativos.

REPORTES - RANGO DE FECHAS Y CIERRES MENSUALES
- Reportes permite filtrar desde/hasta con fechas personalizadas.
- El reporte abre por defecto en el mes actual, por lo que las cifras del nuevo mes empiezan desde cero sin eliminar el historial.
- “Guardar como mes” guarda una foto de ventas, ganancia estimada, operaciones y unidades en la colección reportesMensuales de Firebase, identificada por AAAA-MM.
- Guardar de nuevo el mismo mes actualiza ese cierre. No se borran ventas ni se modifica caja o stock.

INTEGRACIÓN DE FOTOS DE TIENDA NUBE
- En Gestión → Stock vs Tienda Nube está disponible “Sincronizar fotos”.
- Guarda imageUrl e images en los productos de Firebase y muestra miniaturas en Inventario.
- No modifica stock, precios, costos, variantes ni movimientos.
- Requiere configurar las variables privadas en el hosting; ver CONFIGURAR-TIENDANUBE-FOTOS.md.


Actualización v37: botón superior para reabrir/cerrar menú; filtros de historial desplegables; ajustes de inventario móvil y manejo de errores al borrar productos.
