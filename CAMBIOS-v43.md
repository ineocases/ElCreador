# iNeo Gestión v43 — Fotos en los productos

Cambian solo **3 archivos**: `index.html`, `styles.css` y `app.js`. No se borra ni se migra ningún dato.
Incluye todo lo de la v40, v41 y v42.

## Cómo poner una foto
Funciona igual desde la compu y desde el celular (en el celular te deja elegir entre sacar la foto o elegirla de la galería):
- **En la lista de Inventario**: tocá la miniatura del producto (al pasar el mouse aparece una cámara) → elegís la foto → listo, se guarda sola.
- **Arrastrando**: soltá una imagen sobre la miniatura de cualquier producto de la lista.
- **En “Editar rápido”**: sección *Foto y datos del producto* → **Subir/Cambiar foto**, **Usar un link** o **Quitar**. También podés **arrastrar** una imagen ahí o **pegarla con Ctrl + V**. La foto se guarda al instante, sin esperar al botón Guardar.
- **En la ficha del producto** (la vista de detalle): misma botonera, con la foto grande.
- **En el formulario completo** (nuevo producto o editar): bloque *Foto del producto* arriba de todo; se guarda junto con el producto.
- **Usar un link**: si la foto ya está en internet (por ejemplo la de Tienda Nube), pegás el link y se usa directo.

## Dónde se ven
Lista de Inventario, panel de edición rápida, ficha del producto, formulario y el **buscador de productos de la pantalla de Ventas** (y el producto elegido), para identificar el producto de un vistazo. Si un producto no tiene foto, sigue mostrando la inicial.
En Inventario, **Más filtros → Foto** permite ver solo los **Sin foto** (para ir completándolos) o los **Con foto**.

## Cómo se guardan (sin servicios extra)
No hace falta Firebase Storage ni otra cuenta: la foto se **achica en el navegador** antes de subirla y se guarda en tu mismo Firestore:
- una **miniatura cuadrada de 72 px** (~2–4 KB) dentro del producto: es la que se ve en listas y buscadores, y no hace pesada la carga;
- una **foto de hasta 640 px** (~30–60 KB) en un documento aparte (`imagenesProducto`), que se descarga recién al abrir la ficha o el panel.
Una foto de celular de ~10 MB queda en unas pocas decenas de KB. Se aceptan JPG, PNG y WebP (hasta 30 MB de origen); los PNG con transparencia quedan con fondo blanco.

## Cosas que conviene saber
- Si un producto tiene **foto subida y también link** (por ejemplo, de la sincronización con Tienda Nube), se muestra la subida.
- **Quitar foto** borra la foto subida y el link.
- **Borrar un producto** borra también su foto grande.
- **Exportar respaldo** incluye las miniaturas (van dentro de los productos), pero **no** las fotos grandes (son documentos aparte).
- Con muchos productos con foto, cada carga trae ~3 KB extra por producto (ej.: 1.000 fotos ≈ 3 MB). Si algún día querés fotos grandes en las listas, el siguiente paso sería usar Firebase Storage.
- Al subir se necesita internet; si no hay conexión, avisa y no guarda.

## Cómo publicarlo
1. Exportá un respaldo (Configuración).
2. Reemplazá `index.html`, `styles.css` y `app.js`.
3. Abrí con `Ctrl + F5` (en celular, cerrá y volvé a abrir la pestaña).
No hace falta cambiar las reglas de Firestore (las actuales ya permiten la colección nueva).

## Qué se probó
La compresión de fotos se probó en un Chromium real (foto de 4032×3024 y 9,7 MB → 11 KB y miniatura de 1,5 KB; fotos verticales, chicas, PNG con transparencia, JPG, archivos que no son imagen y archivos rotos). El resto (subir, cambiar, link, quitar, arrastrar, pegar, ficha, formulario, filtro, buscador de ventas y borrado) con 42 comprobaciones automáticas sobre una base simulada, más las 263 anteriores, todas en verde.
**No se probó con tu base real de Firebase ni en un celular físico.** Después de publicar, probá subir una foto desde el celular y desde la compu.
