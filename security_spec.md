# Especificación de Seguridad Firestore — VigiVector Web

## 1. Invariantes de Datos
1. **Privacidad de domicilios**: Todo reporte ciudadano debe crear de manera atómica un documento privado (`reportes/{id}`) y su proyección pública (`reportes_publicos/{id}`) con ubicación redondeada a ~100 m (`lat_publica`, `lng_publica`). El público jamás puede leer `reportes/{id}`.
2. **Integridad de estado inicial**: Un reporte creado desde el portal público nunca puede nacer con estado `atendido`. Solo usuarios autenticados con rol verificado `municipio` o `admin` pueden cambiar el estado a `atendido`, `validado_ia`, `dudoso` o `rechazado_ia`.
3. **Bloqueo de auto-privilegio**: Ningún usuario puede asignarse el rol `municipio` o `admin` en `usuarios/{uid}` al registrarse o actualizar su propio perfil (excepto el correo administrador preautorizado con `email_verified == true`).
4. **Confinamiento de brigadas**: Solo personal con rol `municipio` o `admin` puede leer o crear lotes en `brigadas_cargas/{cargaId}`.
5. **Límites volumétricos y de tipo**: Todos los identificadores cumplen `^[a-zA-Z0-9_\-]+$` ($\le 128$ caracteres) y todas las cadenas y arreglos tienen límites estrictos de tamaño.

## 2. "Dirty Dozen" — Cargas Maliciosas Evaluadas
1. Lectura pública (`get`/`list`) sobre `reportes/{id}` intentando extraer coordenadas exactas (`lat`, `lng`) o comentarios privados.
2. Creación de `reportes/{id}` sin crear su pareja atómica `reportes_publicos/{id}` (o viceversa).
3. Creación de `reportes/{id}` con `estado: "atendido"` desde el flujo ciudadano sin autenticar.
4. Creación de `reportes/{id}` con un campo fantasma (`isVerified: true`) para engañar la moderación.
5. Creación de `reportes/{id}` con `comentario` de 1 MB o `foto_url` con esquema `javascript:`.
6. Creación de `reportes/{id}` con `creado_en` falsificado distinto a `request.time`.
7. Actualización de `reportes/{id}` por un ciudadano autenticado sin rol `municipio`/`admin`.
8. Actualización de `reportes/{id}` por `municipio` intentando alterar `lat`, `lng`, `foto_url` o `creado_en` (campos inmutables).
9. Registro en `usuarios/{uid}` con `rol: "admin"` por un usuario cualquiera.
10. Acceso a `usuarios/{otroUid}` por un usuario con `email_verified: false` suplantando el correo administrador.
11. Creación en `brigadas_cargas/{id}` con un arreglo `registros` superior al límite permitido o por usuario sin rol.
12. Escritura o borrado sobre ruta arbitraria `/otra_coleccion/{id}` (bloqueado por red global de denegación por defecto).
