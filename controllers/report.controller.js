'use strict';

const pool = require('../config/db');
const { parseDateRange } = require('../utils/validation');

function dateConditions(alias, dateRange) {
  const conditions = [];
  const params = [];
  if (dateRange.from) {
    conditions.push(`${alias}.fecha >= ?`);
    params.push(`${dateRange.from} 00:00:00`);
  }
  if (dateRange.to) {
    conditions.push(`${alias}.fecha < DATE_ADD(?, INTERVAL 1 DAY)`);
    params.push(`${dateRange.to} 00:00:00`);
  }
  return { sql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

// Resumen para el dashboard. Las ventas respetan el rango; el inventario es el estado actual.
async function getSummary(req, res) {
  const dateRange = parseDateRange(req.query.desde, req.query.hasta);
  if (!dateRange.valid) {
    return res.status(400).json({ error: 'El rango de fechas no es válido.' });
  }

  const salesFilter = dateConditions('v', dateRange);
  const reportFilter = dateConditions('v', dateRange);

  try {
    const [[sales]] = await pool.execute(
      `SELECT COUNT(*) AS cantidad_ventas,
              COALESCE(SUM(v.total), 0) AS importe_ventas
       FROM ventas v ${salesFilter.sql}`,
      salesFilter.params
    );

    const [[inventory]] = await pool.execute(`
      SELECT COUNT(*) AS productos_activos,
             COALESCE(SUM(p.stock), 0) AS unidades,
             COALESCE(SUM(CASE WHEN p.stock = 0 THEN 1 ELSE 0 END), 0) AS agotados,
             COALESCE(SUM(CASE WHEN p.stock > 0 AND p.stock <= p.stock_minimo THEN 1 ELSE 0 END), 0) AS stock_bajo,
             COALESCE(SUM(p.stock * p.precio), 0) AS valor_inventario
      FROM productos p
      WHERE p.activo = 1
    `);

    const [topProducts] = await pool.execute(
      `SELECT dv.id_producto, MAX(dv.nombre_producto) AS nombre_producto,
              SUM(dv.cantidad) AS unidades_vendidas,
              SUM(dv.subtotal) AS importe
       FROM detalle_venta dv
       INNER JOIN ventas v ON v.id_venta = dv.id_venta
       ${reportFilter.sql}
       GROUP BY dv.id_producto
       ORDER BY unidades_vendidas DESC, importe DESC
       LIMIT 5`,
      reportFilter.params
    );

    // Agrupar primero por el alias de la fecha en una subconsulta.
    // Así evitamos que ONLY_FULL_GROUP_BY interprete CAST(DATE(v.fecha))
    // como una columna no agrupada y conservamos YYYY-MM-DD para el frontend.
    const [salesByDay] = await pool.execute(
      `SELECT DATE_FORMAT(diario.dia, '%Y-%m-%d') AS dia,
              diario.cantidad_ventas,
              diario.importe
       FROM (
         SELECT DATE(v.fecha) AS dia,
                COUNT(*) AS cantidad_ventas,
                COALESCE(SUM(v.total), 0) AS importe
         FROM ventas v ${salesFilter.sql}
         GROUP BY dia
       ) AS diario
       ORDER BY diario.dia ASC`,
      salesFilter.params
    );

    return res.json({
      ventas: {
        cantidad: Number(sales.cantidad_ventas),
        importe: Number(sales.importe_ventas)
      },
      inventario: {
        productos_activos: Number(inventory.productos_activos),
        unidades: Number(inventory.unidades),
        agotados: Number(inventory.agotados),
        stock_bajo: Number(inventory.stock_bajo),
        valor: Number(inventory.valor_inventario)
      },
      productos_mas_vendidos: topProducts.map(item => ({
        id_producto: Number(item.id_producto),
        nombre: item.nombre_producto,
        unidades: Number(item.unidades_vendidas),
        importe: Number(item.importe)
      })),
      ventas_por_dia: salesByDay.map(item => ({
        fecha: item.dia,
        cantidad: Number(item.cantidad_ventas),
        importe: Number(item.importe)
      }))
    });
  } catch (error) {
    console.error('Error generando resumen:', error);
    return res.status(500).json({ error: 'No se pudo generar el resumen.' });
  }
}

module.exports = { getSummary };
