'use strict';

const pool = require('../config/db');
const {
  parseInteger,
  parseDateRange,
  normalizeOptionalText
} = require('../utils/validation');

// Historial paginado de entradas, salidas y ajustes de inventario.
async function listMovements(req, res) {
  const query = normalizeOptionalText(req.query.q, 100);
  const dateRange = parseDateRange(req.query.desde, req.query.hasta);
  const page = parseInteger(req.query.pagina ?? '1', 1, 100000);
  const pageSize = parseInteger(req.query.limite ?? '20', 1, 100);
  const type = req.query.tipo;
  const productId = req.query.producto === undefined || req.query.producto === ''
    ? null
    : parseInteger(req.query.producto, 1, 4_294_967_295);

  if (!query.valid || !dateRange.valid || page === null || pageSize === null ||
      (type !== undefined && !['ENTRADA', 'SALIDA', 'AJUSTE'].includes(type)) ||
      (req.query.producto !== undefined && req.query.producto !== '' && productId === null)) {
    return res.status(400).json({ error: 'Filtros o paginación no válidos.' });
  }

  const conditions = [];
  const params = [];
  if (type) {
    conditions.push('m.tipo = ?');
    params.push(type);
  }
  if (productId !== null) {
    conditions.push('m.id_producto = ?');
    params.push(productId);
  }
  if (query.value) {
    conditions.push('(p.nombre LIKE ? OR p.codigo LIKE ? OR COALESCE(u.nombre, \'Carga inicial\') LIKE ? OR COALESCE(m.nota, \'\') LIKE ?)');
    const pattern = `%${query.value}%`;
    params.push(pattern, pattern, pattern, pattern);
  }
  if (dateRange.from) {
    conditions.push('m.fecha >= ?');
    params.push(`${dateRange.from} 00:00:00`);
  }
  if (dateRange.to) {
    conditions.push('m.fecha < DATE_ADD(?, INTERVAL 1 DAY)');
    params.push(`${dateRange.to} 00:00:00`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const joins = `
    FROM movimientos m
    INNER JOIN productos p ON p.id_producto = m.id_producto
    LEFT JOIN usuarios u ON u.id_usuario = m.id_usuario
  `;
  const offset = (page - 1) * pageSize;

  try {
    const [[countRow]] = await pool.execute(
      `SELECT COUNT(*) AS total ${joins} ${where}`,
      params
    );
    const [rows] = await pool.execute(
      `SELECT m.id_movimiento, m.id_producto, m.id_venta, m.tipo,
              m.sentido_ajuste, m.cantidad, m.nota, m.fecha,
              p.codigo, p.nombre AS producto,
              u.nombre AS trabajador
       ${joins} ${where}
       ORDER BY m.fecha DESC, m.id_movimiento DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    const total = Number(countRow.total);
    return res.json({
      items: rows,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) }
    });
  } catch (error) {
    console.error('Error consultando movimientos:', error);
    return res.status(500).json({ error: 'No se pudo consultar el historial de movimientos.' });
  }
}

module.exports = { listMovements };
