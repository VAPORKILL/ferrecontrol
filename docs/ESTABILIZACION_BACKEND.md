# FerreControl — estabilización del backend

## Cambios incluidos

- Validación de variables obligatorias de MySQL y del puerto de escucha.
- Rechazo de JWT ausente, de ejemplo o demasiado corto al iniciar el servidor.
- Rechazo de usuario MySQL `root` y de `allowPublicKeyRetrieval` en producción.
- Serialización de importes `DECIMAL` como cadenas desde MySQL.
- Cookies HttpOnly, SameSite=Lax, ruta explícita y Secure en producción.
- Firma y verificación JWT con emisor y audiencia definidos.
- Limitación de solicitudes en login y registro de compras públicas.
- Comprobación de origen y Fetch Metadata en métodos que modifican información.
- Encabezados de seguridad y Content Security Policy compatible con los recursos locales y Socket.IO.
- Validación de texto, identificadores, cantidades y límites DECIMAL/INT.
- Protección transaccional de entradas de stock y de la edición de productos.
- Control de límite superior de existencias para evitar desbordamientos de INT.
- Comparación bcrypt ficticia cuando el correo no existe para reducir diferencias de tiempo en login.
- Corrección del SQL de productos de demostración para no registrar entradas iniciales de productos que ya existían.
- Pruebas unitarias con `node:test`.
- Endpoints de inventario para registrar ajustes con motivo y dirección.
- Historial de movimientos con filtros y paginación.
- Historial de ventas paginado, con búsqueda por folio/cliente y rango de fechas.
- Endpoint de detalle de venta con nombre del producto conservado al momento de la compra.
- Endpoint de resumen para dashboard, ventas por día y productos más vendidos.
- Preparación de esquema MySQL independiente del código de la aplicación; el esquema se ejecuta desde un script PowerShell separado, no desde el ZIP de la app.
- Endpoints protegidos para cargar, reemplazar y eliminar imágenes de productos.
- Validación de firma real JPEG/PNG/WebP, tamaño máximo de 3 MB y nombres de archivo aleatorios.
- Rediseño de las vistas públicas y administrativas, con comprobación automatizada de los IDs consumidos por el frontend.

## Verificación ejecutada

```powershell
npm test
```

Resultado en el entorno de revisión: 22 pruebas aprobadas, 0 fallidas. Incluye pruebas con conexiones simuladas para validar rollback/commit de ajustes y compras, además de validaciones, middleware, contratos HTML/JavaScript y carga/eliminación de imágenes mediante la API protegida. Todos los archivos JavaScript pasan `node --check`. Las conexiones simuladas no sustituyen una prueba de integración con MySQL real.

## Verificaciones pendientes

- Ejecutar `Preparar_MySQL_FerreControl.ps1` desde PowerShell y verificar el catálogo en MySQL 8.4.
- Probar las rutas contra una instancia real de MySQL 8.
- Probar compras simultáneas y rollback ante fallos de consulta.
- Verificar cookies y origen desde el dominio real donde se publicará el túnel o servidor.
- Ejecutar auditoría de dependencias cuando el registro de npm esté accesible.
- Revisar una instalación limpia con el usuario restringido `ferrecontrol_app`.
- Confirmar que `uploads/products/` tiene almacenamiento persistente y se respalda junto con MySQL.

El limitador incluido se almacena en memoria y es adecuado para una única instancia del prototipo. En un despliegue con varias instancias se debe reemplazar por un almacenamiento compartido.
