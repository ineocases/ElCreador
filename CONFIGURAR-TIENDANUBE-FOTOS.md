# Conectar fotos de Tienda Nube con iNeo Gestión

La integración agrega **Sincronizar fotos** en **Gestión → Stock vs Tienda Nube**. Consulta las imágenes del catálogo mediante una función privada del servidor y guarda las URLs en los documentos existentes de la colección `productos` de Firebase/Firestore (`imageUrl`, `images`, `photoUpdatedAt`). No crea ni elimina productos y no cambia precios, costos, variantes, stock, ventas ni compras.

## Variables de entorno del hosting

En el proyecto de Vercel que publica iNeo Gestión, agregá:

- `TIENDANUBE_ACCESS_TOKEN`: token privado de la app instalada/autorizada para la tienda.
- `TIENDANUBE_CONTACT_EMAIL`: email de contacto válido para identificar las llamadas a la API.
- `TIENDANUBE_STORE_ID`: ID numérico de tu tienda. Por defecto queda `6194482`, que es el ID configurado en el sitio Mayorista que compartiste. Si tu tienda real tiene otro ID, reemplazalo por el correcto.
- `TIENDANUBE_APP_NAME`: opcional; por defecto `iNeo Gestion`.

El token debe existir **solo** como variable de entorno del hosting. No lo pongas en `app-v31.js`, `index.html`, Firebase ni el repositorio. Si estuvo publicado, revocalo y generá uno nuevo.

La aplicación autorizada necesita el permiso `read_products`. Después de cargar las variables, redeplegá el proyecto. El hosting debe servir la carpeta `api/` como funciones de servidor (el archivo `vercel.json` ya viene incluido para Vercel).

## Cómo usarlo

1. Abrí iNeo Gestión y entrá en **Stock vs Tienda Nube**.
2. Pulsá **Sincronizar fotos** y revisá el resumen de coincidencias.
3. Confirmá solo si las coincidencias parecen correctas.
4. Las fotos se guardan en los productos existentes. Si no hay una coincidencia única y segura, el producto se omite y se informa en la consola del navegador.
5. En Inventario se muestra una miniatura de `imageUrl` cuando está disponible.

La coincidencia prioriza el ID/handle de Tienda Nube guardado en el producto y usa el nombre exacto normalizado como alternativa solo si es único. Los productos duplicados o ambiguos no se actualizan automáticamente. Hacé un respaldo JSON antes de la primera sincronización.

## Importante

Esta función trae URLs de imágenes de Tienda Nube; no descarga ni duplica los archivos en Firebase Storage. Si el catálogo de Tienda Nube no tiene fotos, no se puede crear una imagen desde esta integración.
