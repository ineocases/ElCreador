# Configurar el acceso seguro de iNeo Gestión

La aplicación ahora solicita inicio de sesión con Firebase Authentication antes de cargar datos. El archivo `firestore.rules` también está preparado para limitar el acceso al UID del administrador.

## Importante antes de publicar

La autenticación de la interfaz no protege por sí sola Firestore. Para que los datos estén protegidos, hay que configurar Authentication y desplegar reglas seguras en el proyecto Firebase correcto. No compartas el proyecto hasta completar estos pasos.

## Pasos

1. Abrí Firebase Console y seleccioná el proyecto `gestion-366bf`.
2. Entrá en **Authentication → Sign-in method** y habilitá **Correo electrónico/Contraseña**.
3. En **Authentication → Users**, creá manualmente el usuario administrador. No agregues una opción de registro público a la aplicación.
4. Copiá el **UID** de ese usuario.
5. Abrí `firestore.rules` y reemplazá `REEMPLAZAR_POR_UID_ADMIN_REAL` por el UID exacto, conservando las comillas simples.
6. Revisá que el UID sea correcto antes de desplegar. Si queda el marcador, las reglas bloquearán todas las lecturas y escrituras, incluido el acceso del administrador.
7. Desplegá las reglas en Firebase Console → Firestore Database → Rules, o con Firebase CLI después de revisar el proyecto seleccionado.
8. Probá iniciar sesión y realizar operaciones de prueba. No hagas pruebas destructivas con registros reales.

## Publicación de la web

Subí los archivos actualizados del proyecto a tu hosting. La publicación del frontend (por ejemplo, Vercel) NO publica automáticamente las reglas de Firestore. Son dos despliegues distintos.

## Limitaciones y precauciones

- No se pueden crear el usuario ni desplegar reglas desde este proyecto local: hace falta acceso autorizado a Firebase Console.
- No habilites reglas `allow read, write: if true` en producción.
- El archivo de reglas restringe el acceso a un único UID. Si necesitás más administradores, diseñá una lista de UID autorizados o roles verificados; no abras el acceso a cualquier usuario autenticado.
- Antes de desplegar, exportá un respaldo desde Configuración y verificá el proyecto Firebase seleccionado.
