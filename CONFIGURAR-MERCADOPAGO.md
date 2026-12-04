# Cobrar con link / QR de Mercado Pago

El botón **Mercado Pago: link / QR** de la venta puede funcionar de dos maneras:

## Sin configurar nada (alias)
Muestra tu **alias o CVU** de Mercado Pago, con su QR y el monto a transferir. Lo cargás una vez en el mismo panel (botón *Guardar*).

## Con link de monto exacto (recomendado)
1. Entrá a https://www.mercadopago.com.ar/developers y creá una **aplicación** (Checkout Pro).
2. Copiá el **Access Token** de producción (empieza con `APP_USR-`).
3. En Vercel: *Project → Settings → Environment Variables* y agregá `MP_ACCESS_TOKEN` con ese valor. Volvé a publicar.
4. En la venta, tocá el botón: genera el link y el QR con el total. El cliente paga y el dinero va a tu cuenta de Mercado Pago.

Notas:
- El token vive solo en el hosting; nunca llega al navegador.
- El sistema **no se entera solo** de que el cliente pagó: cuando veas el aviso de Mercado Pago, tocá *Ya me pagó* y confirmá la venta.
- Cualquiera que conozca la dirección de tu sistema podría pedir links de pago (solo crea links, no mueve dinero). Si te preocupa, agregá login a la app o restringí `/api/mp-link`.
