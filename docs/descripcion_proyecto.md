# FerreControl: descripción del proyecto

## Problema

En una ferretería pequeña, llevar las existencias en libretas o archivos separados puede generar diferencias entre los productos que aparecen disponibles y los que realmente quedan. También puede ser difícil revisar las ventas recientes y detectar a tiempo qué productos necesitan reabastecimiento.

## Solución propuesta

FerreControl es una aplicación web que centraliza el catálogo, las compras y el inventario en una base de datos MySQL. Los invitados consultan los productos y registran compras sin crear una cuenta. Los trabajadores inician sesión en un acceso separado para administrar productos, registrar entradas y ajustes de mercancía, consultar el historial de movimientos y ventas y generar reportes básicos.

Cuando se registra una compra, el backend valida las cantidades y precios con la información de MySQL. Después guarda la venta, el detalle de sus productos, descuenta las existencias y registra los movimientos dentro de una transacción. Si una parte falla, la transacción se revierte para evitar que los datos queden incompletos.

Después de confirmar el cambio en la base de datos, Socket.IO avisa a los navegadores conectados. Cada pantalla vuelve a consultar la API para mostrar las existencias actualizadas.

## Objetivo general

Desarrollar una aplicación web sencilla para administrar ventas e inventario de una ferretería, conectando un frontend HTML, CSS y JavaScript con una API REST desarrollada en Node.js y Express y una base de datos MySQL 8.

## Objetivos específicos

- Organizar productos, categorías, ventas y movimientos en una base de datos relacional.
- Permitir que los invitados consulten productos y registren compras.
- Permitir que los trabajadores inicien sesión en un área privada.
- Proteger las contraseñas de los trabajadores mediante bcrypt y usar JWT para validar sus sesiones.
- Descontar existencias automáticamente después de una compra.
- Registrar entradas y ajustes de existencias con motivo, conservando un historial de movimientos.
- Notificar a los navegadores cuando cambia el inventario mediante Socket.IO.
- Mostrar información que ayude a identificar productos disponibles, agotados o con stock bajo.
- Consultar ventas por periodo, productos más vendidos y valores generales de inventario.

## Roles

### Invitado

No necesita cuenta. Puede consultar el catálogo, buscar y filtrar productos, armar un carrito y registrar una compra de demostración indicando su nombre y, opcionalmente, teléfono.

### Trabajador

Inicia sesión con correo y contraseña. Puede consultar y editar productos, desactivarlos, registrar entradas y ajustes con motivo, consultar movimientos, revisar el historial y detalle de ventas y generar reportes básicos.

## Tecnologías

- MySQL 8: almacenamiento de la información.
- Docker: ejecución local de MySQL.
- Node.js: entorno de ejecución del backend.
- Express: creación de la API REST.
- HTML, CSS y JavaScript: interfaz del usuario.
- mysql2: conexión entre Node.js y MySQL.
- bcryptjs: generación y comparación de hashes de contraseña.
- jsonwebtoken: creación y validación de tokens JWT.
- Socket.IO: comunicación en tiempo real entre el servidor y los navegadores.

## Alcance y límites

El sistema es un prototipo académico que registra compras de demostración y ofrece reportes básicos; no procesa pagos, no emite facturas, no gestiona devoluciones ni proveedores. Las notificaciones en tiempo real funcionan mientras el servidor Node.js está encendido y los navegadores están conectados.

## Cómo apoya las decisiones

La consulta de existencias permite saber qué productos están disponibles. La comparación entre stock actual y stock mínimo ayuda a identificar qué artículos requieren reabastecimiento. El historial de ventas permite revisar operaciones recientes. La actualización en tiempo real reduce la posibilidad de que un usuario trabaje con existencias que ya cambiaron.


El catálogo incluye diez categorías y 78 productos de demostración. Los trabajadores pueden cargar imágenes JPG, PNG o WebP de hasta 3 MB; Express valida la firma del archivo, lo guarda en `uploads/products/` y MySQL almacena la ruta en `productos.imagen_url`.
