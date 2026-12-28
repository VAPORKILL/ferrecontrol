'use strict';

process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
process.env.DB_USER = process.env.DB_USER || 'ferrecontrol_test';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'test-only-password';
process.env.DB_NAME = process.env.DB_NAME || 'ferrecontrol_test';
process.env.DB_PORT = process.env.DB_PORT || '3306';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

// La prueba usa un pool simulado; no requiere un servidor MySQL real.
const simulatedPool = { execute: async () => { throw new Error('Pool no configurado para esta prueba.'); } };
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'mysql2/promise') {
    return { createPool: () => simulatedPool };
  }
  if (request === 'dotenv') {
    return { config: () => ({ parsed: {} }) };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const pool = require('../config/db');
Module._load = originalLoad;
const { getSummary } = require('../controllers/report.controller');

function makeResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('getSummary agrupa las ventas diarias por alias y conserva fecha YYYY-MM-DD', async () => {
  const originalExecute = pool.execute;
  const calls = [];

  pool.execute = async (sql, params = []) => {
    calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });

    if (/SELECT COUNT\(\*\) AS cantidad_ventas/.test(sql)) {
      return [[{ cantidad_ventas: 2, importe_ventas: '350.00' }], []];
    }
    if (/FROM productos p/.test(sql)) {
      return [[{
        productos_activos: 78,
        unidades: 450,
        agotados: 2,
        stock_bajo: 5,
        valor_inventario: '12500.00'
      }], []];
    }
    if (/FROM detalle_venta dv/.test(sql)) {
      return [[{
        id_producto: 3,
        nombre_producto: 'Martillo',
        unidades_vendidas: 4,
        importe: '200.00'
      }], []];
    }
    if (/DATE_FORMAT\(diario\.dia/.test(sql)) {
      return [[{
        dia: '2026-12-15',
        cantidad_ventas: 2,
        importe: '350.00'
      }], []];
    }
    throw new Error(`Consulta inesperada: ${sql}`);
  };

  const req = { query: { desde: '2026-12-01', hasta: '2026-12-15' } };
  const res = makeResponse();

  try {
    await getSummary(req, res);
  } finally {
    pool.execute = originalExecute;
  }

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ventas_por_dia[0].fecha, '2026-12-15');
  assert.equal(res.body.ventas_por_dia[0].cantidad, 2);
  assert.equal(res.body.ventas_por_dia[0].importe, 350);

  const dailyQuery = calls.find(call => /DATE_FORMAT\(diario\.dia/.test(call.sql));
  assert.ok(dailyQuery, 'debe ejecutarse la consulta de ventas por día');
  assert.match(dailyQuery.sql, /SELECT DATE\(v\.fecha\) AS dia/);
  assert.match(dailyQuery.sql, /GROUP BY dia/);
  assert.match(dailyQuery.sql, /ORDER BY diario\.dia ASC/);
  assert.doesNotMatch(dailyQuery.sql, /CAST\(DATE\(v\.fecha\) AS CHAR\)/);
  assert.deepEqual(dailyQuery.params, ['2026-12-01 00:00:00', '2026-12-15 00:00:00']);
});
