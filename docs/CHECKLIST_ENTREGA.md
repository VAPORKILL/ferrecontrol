# Checklist de pruebas FerreControl

## Instalación limpia

- [ ] Ejecutar `Preparar_MySQL_FerreControl.ps1` desde PowerShell y usar `ferreteria_db_nueva`.
- [ ] Comprobar que se crean seis tablas, diez categorías y 78 productos de ejemplo.
- [ ] Configurar `.env` con `DB_NAME=ferreteria_db_nueva`.
- [ ] Crear un trabajador con `npm run create-worker`.
- [ ] Ejecutar `npm test` y `npm run dev`.

## Catálogo e imágenes

- [ ] Abrir `/` y comprobar que el catálogo carga sus productos.
- [ ] Abrir `/trabajador.html` y entrar con el trabajador.
- [ ] Crear un producto sin imagen.
- [ ] Editar ese producto y agregar un archivo JPG, PNG o WebP menor de 3 MB.
- [ ] Comprobar que se muestra la imagen en la tabla del panel y en el catálogo público.
- [ ] Reemplazar la imagen y comprobar que la anterior deja de estar referenciada.
- [ ] Quitar la imagen y comprobar que `imagen_url` vuelve a `NULL`.
- [ ] Intentar subir un archivo que no sea imagen y confirmar que la API lo rechaza.
- [ ] Intentar subir una imagen mayor de 3 MB y confirmar que la API responde con error 413.

## Inventario y ventas

- [ ] Crear un artículo con stock inicial y comprobar su movimiento de entrada.
- [ ] Registrar una entrada adicional y revisar el historial.
- [ ] Probar un ajuste de aumento y otro de disminución.
- [ ] Intentar disminuir más unidades de las disponibles y comprobar que se rechaza.
- [ ] Registrar una compra de demostración y comprobar venta, detalle, descuento y movimiento.
- [ ] Comprobar actualización de stock en dos ventanas abiertas mediante Socket.IO.
- [ ] Consultar historial, detalle de venta y reportes.

## Seguridad y datos

- [ ] Comprobar que rutas administrativas requieren sesión.
- [ ] Comprobar que archivos `.env` no se comparten.
- [ ] Respaldar SQL y también `uploads/products/`.
- [ ] Verificar que la base anterior `ferreteria_db` sigue intacta.
