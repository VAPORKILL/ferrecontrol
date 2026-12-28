'use strict';

const pool = require('../config/db');
const {
  parseInteger,
  parseMoneyCents,
  normalizeRequiredText,
  normalizeOptionalText,
  parseDateRange,
  MAX_SALE_TOTAL_CENTS
} = require('../utils/validation');

// Registra una compra de invitado. El precio siempre se consulta en MySQL.
async function createSale(req, res) {
  const body = req.body || {};
  const nombre = normalizeRequiredText(body.nombre, 100);
  const telefono = normalizeOptionalText(body.telefono, 25);
  const items = body.items;

  if (!nombre || !telefono.valid || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Escribe un nombre válido y agrega al menos un producto.' });
  }
  if (items.length > 30) {
    return res.status(400).json({ error: 'La compra contiene demasiados productos diferentes.' });
  }

  // Combina renglones repetidos y valida identificadores y cantidades.
  const quantities = new Map();
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return res.status(400).json({ error: 'Hay un producto o cantidad no válida.' });
    }

    const id = parseInteger(item.id_producto, 1, 4_294_967_295);
    const quantity = parseInteger(item.cantidad, 1, 500);
    if (id === null || quantity === null) {
      return res.status(400).json({ error: 'Hay un producto o cantidad no válida.' });
    }

    const newQuantity = (quantities.get(id) || 0) + quantity;
    if (newQuantity > 500) {
      return res.status(400).json({ error: 'La cantidad por producto no puede superar 500 unidades.' });
    }
    quantities.set(id, newQuantity);
  }

  // Consultar siempre los productos en el mismo orden reduce el riesgo de deadlocks.
  const ids = [...quantities.keys()].sort((a, b) => a - b);
  let connection;

  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const placeholders = ids.map(() => '?').join(',');
    const [products] = await connection.execute(
      `SELECT id_producto, nombre, precio, stock
       FROM productos
       WHERE activo = 1 AND id_producto IN (${placeholders})
       ORDER BY id_producto
       FOR UPDATE`,
      ids
    );

    if (products.length !== ids.length) {
      await connection.rollback();
      return res.status(400).json({ error: 'Uno de los productos ya no está disponible.' });
    }

    let totalCentavos = 0;
    const saleItems = [];

    for (const product of products) {
      const quantity = quantities.get(Number(product.id_producto));
      if (!Number.isInteger(Number(product.stock)) || Number(product.stock) < quantity) {
        await connection.rollback();
        return res.status(409).json({
          error: `No hay suficiente stock de ${product.nombre}. Disponible: ${product.stock}.`
        });
      }

      const unitPriceCents = parseMoneyCents(product.precio);
      if (unitPriceCents === null) {
        throw new Error(`El precio almacenado para el producto ${product.id_producto} no es válido.`);
      }

      const subtotalCents = unitPriceCents * quantity;
      if (!Number.isSafeInteger(subtotalCents) ||
          totalCentavos > MAX_SALE_TOTAL_CENTS - subtotalCents) {
        await connection.rollback();
        return res.status(400).json({ error: 'El importe total supera el máximo permitido.' });
      }
      totalCentavos += subtotalCents;

      saleItems.push({
        id_producto: Number(product.id_producto),
        nombre: product.nombre,
        cantidad: quantity,
        precio_unitario: (unitPriceCents / 100).toFixed(2),
        subtotal: (subtotalCents / 100).toFixed(2)
      });
    }

    const total = (totalCentavos / 100).toFixed(2);
    const [saleResult] = await connection.execute(
      'INSERT INTO ventas (nombre_cliente, telefono_cliente, total) VALUES (?, ?, ?)',
      [nombre, telefono.value, total]
    );
    const saleId = saleResult.insertId;

    for (const item of saleItems) {
      await connection.execute(
        `INSERT INTO detalle_venta
         (id_venta, id_producto, nombre_producto, cantidad, precio_unitario, subtotal)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [saleId, item.id_producto, item.nombre, item.cantidad,
          item.precio_unitario, item.subtotal]
      );

      const [updateResult] = await connection.execute(
        'UPDATE productos SET stock = stock - ? WHERE id_producto = ? AND stock >= ?',
        [item.cantidad, item.id_producto, item.cantidad]
      );
      if (updateResult.affectedRows !== 1) {
        throw new Error('El inventario cambió durante la compra. Intenta nuevamente.');
      }

      await connection.execute(
        `INSERT INTO movimientos (id_producto, id_venta, tipo, cantidad, nota)
         VALUES (?, ?, 'SALIDA', ?, 'Salida por compra de invitado')`,
        [item.id_producto, saleId, item.cantidad]
      );
    }

    // Venta, detalle, stock y movimientos se confirman en una sola transacción.
    await connection.commit();
    req.app.get('io')?.emit('inventario:actualizado');

    return res.status(201).json({
      mensaje: 'Compra registrada correctamente.',
      id_venta: saleId,
      total: Number(total),
      productos: saleItems.map(item => ({
        nombre: item.nombre,
        cantidad: item.cantidad,
        subtotal: Number(item.subtotal)
      }))
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('Error registrando compra:', error);
    return res.status(500).json({ error: 'No se pudo registrar la compra.' });
  } finally {
    if (connection) connection.release();
  }
}

// Historial paginado de ventas con búsqueda y filtro de fechas.
async function listSales(req, res) {
  const query = normalizeOptionalText(req.query.q, 100);
  const dateRange = parseDateRange(req.query.desde, req.query.hasta);
  const page = parseInteger(req.query.pagina ?? '1', 1, 100000);
  const pageSize = parseInteger(req.query.limite ?? '20', 1, 100);

  if (!query.valid || !dateRange.valid || page === null || pageSize === null) {
    return res.status(400).json({ error: 'Filtros o paginación no válidos.' });
  }

  const conditions = [];
  const params = [];
  if (query.value) {
    conditions.push('(CAST(v.id_venta AS CHAR) LIKE ? OR v.nombre_cliente LIKE ? OR v.telefono_cliente LIKE ?)');
    const pattern = `%${query.value}%`;
    params.push(pattern, pattern, pattern);
  }
  if (dateRange.from) {
    conditions.push('v.fecha >= ?');
    params.push(`${dateRange.from} 00:00:00`);
  }
  if (dateRange.to) {
    conditions.push('v.fecha < DATE_ADD(?, INTERVAL 1 DAY)');
    params.push(`${dateRange.to} 00:00:00`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (page - 1) * pageSize;

  try {
    const [[countRow]] = await pool.execute(
      `SELECT COUNT(*) AS total FROM ventas v ${where}`,
      params
    );
    const [rows] = await pool.execute(
      `SELECT v.id_venta, v.nombre_cliente, v.telefono_cliente, v.total, v.fecha
       FROM ventas v ${where}
       ORDER BY v.fecha DESC, v.id_venta DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    const total = Number(countRow.total);
    return res.json({
      items: rows,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize)
      }
    });
  } catch (error) {
    console.error('Error consultando ventas:', error);
    return res.status(500).json({ error: 'No se pudo consultar el historial.' });
  }
}

// Consulta el encabezado y los productos guardados como fotografia de la venta.
async function getSaleDetail(req, res) {
  const id = parseInteger(req.params.id, 1, Number.MAX_SAFE_INTEGER);
  if (id === null) return res.status(400).json({ error: 'Folio de venta no válido.' });

  try {
    const [sales] = await pool.execute(
      `SELECT id_venta, nombre_cliente, telefono_cliente, total, fecha, estado
       FROM ventas WHERE id_venta = ?`,
      [id]
    );
    if (!sales.length) return res.status(404).json({ error: 'Venta no encontrada.' });

    const [items] = await pool.execute(
      `SELECT id_detalle, id_producto, nombre_producto, cantidad,
              precio_unitario, subtotal
       FROM detalle_venta
       WHERE id_venta = ?
       ORDER BY id_detalle`,
      [id]
    );

    return res.json({ venta: sales[0], productos: items });
  } catch (error) {
    console.error('Error consultando detalle de venta:', error);
    return res.status(500).json({ error: 'No se pudo consultar el detalle de la venta.' });
  }
}

module.exports = { createSale, listSales, getSaleDetail };
