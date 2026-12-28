# Corrección del resumen de ventas por día

## Problema

En `controllers/report.controller.js`, el resumen diario utilizaba `CAST(DATE(v.fecha) AS CHAR)` y agrupaba por `DATE(v.fecha)`. Con MySQL 8 y `ONLY_FULL_GROUP_BY`, esa diferencia entre la expresión seleccionada y la expresión agrupada podía producir el error 1055 (`ER_WRONG_FIELD_WITH_GROUP`).

## Solución aplicada

La consulta ahora realiza la agregación dentro de una subconsulta:

- La subconsulta selecciona `DATE(v.fecha) AS dia`.
- Agrupa por el alias `dia` (`GROUP BY dia`).
- La consulta exterior convierte la fecha a texto `YYYY-MM-DD` con `DATE_FORMAT`.
- Los filtros `desde` y `hasta` siguen siendo parámetros preparados (`?`); no se concatenan valores del usuario en SQL.

No se desactiva `ONLY_FULL_GROUP_BY` ni se requiere modificar la base de datos.

## Archivos modificados

- `controllers/report.controller.js`
- `test/report.controller.test.js` (prueba de regresión con pool simulado)

## Aplicación del cambio

1. Reemplaza la carpeta del proyecto por el contenido de este ZIP o copia los archivos modificados sobre tu proyecto.
2. Dentro de la carpeta del proyecto ejecuta `npm ci` si aún no instalaste las dependencias.
3. Ejecuta `npm test`.
4. Reinicia el servidor con `npm run dev`.
5. Abre el panel de trabajador y consulta el dashboard o la sección de reportes.

Este cambio es únicamente de código de aplicación. No requiere borrar, recrear ni migrar la base de datos.
