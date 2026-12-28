'use strict';

// Los controladores se prueban con una conexión simulada: valida su flujo
// transaccional sin afirmar que se ejecutó una base de datos MySQL real.
process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
process.env.DB_USER = process.env.DB_USER || 'ferrecontrol_test';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'test-only-password';
process.env.DB_NAME = process.env.DB_NAME || 'ferrecontrol_test';
process.env.DB_PORT = process.env.DB_PORT || '3306';

const test = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../config/db');
const { adjustStock } = require('../controllers/product.controller');
const { createSale } = require('../controllers/sale.controller');
const { MAX_INT_STOCK } = require('../utils/validation');

function makeResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function makeRequest({ params = {}, body = {}, user = { id: 7 } } = {}) {
  const events = [];
  return {
    params,
    body,
    user,
    app: { get: () => ({ emit: event => events.push(event) }) },
    events
  };
}

function withConnection(connection, run) {
  const original = pool.getConnection;
  pool.getConnection = async () => connection;
  return Promise.resolve()
    .then(run)
    .finally(() => { pool.getConnection = original; });
}

function makeConnection(execute) {
  const calls = [];
  const state = { began: 0, committed: 0, rolledBack: 0, released: 0 };
  return {
    calls,
    state,
    async beginTransaction() { state.began += 1; },
    async execute(sql, params) {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      return execute(sql, params, calls.length);
    },
    async commit() { state.committed += 1; },
    async rollback() { state.rolledBack += 1; },
    release() { state.released += 1; }
  };
}

test('ajuste de inventario rechaza una disminución que dejaría stock negativo', async () => {
  const connection = makeConnection(async sql => {
    assert.match(sql, /SELECT id_producto, stock FROM productos/);
    return [[{ id_producto: 4, stock: 5 }], []];
  });
  const req = makeRequest({
    params: { id: '4' },
    body: { cantidad: '6', sentido_ajuste: 'DISMINUCION', nota: 'Conteo físico' }
  });
  const res = makeResponse();

  await withConnection(connection, () => adjustStock(req, res));

  assert.equal(res.statusCode, 409);
  assert.match(res.body.error, /existencias negativas/);
  assert.equal(connection.state.began, 1);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.calls.length, 1);
  assert.equal(connection.state.released, 1);
  assert.deepEqual(req.events, []);
});

test('ajuste de inventario registra la dirección, motivo y stock final', async () => {
  const connection = makeConnection(async (sql, params) => {
    if (/SELECT id_producto, stock FROM productos/.test(sql)) {
      return [[{ id_producto: 4, stock: 5 }], []];
    }
    if (/UPDATE productos SET stock =/.test(sql)) return [{ affectedRows: 1 }, []];
    if (/INSERT INTO movimientos/.test(sql)) return [{ insertId: 90 }, []];
    throw new Error(`Consulta inesperada: ${sql}`);
  });
  const req = makeRequest({
    params: { id: '4' },
    body: { cantidad: '2', sentido_ajuste: 'AUMENTO', nota: 'Conteo físico' }
  });
  const res = makeResponse();

  await withConnection(connection, () => adjustStock(req, res));

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.stock, 7);
  assert.equal(connection.state.committed, 1);
  assert.equal(connection.state.rolledBack, 0);
  const movement = connection.calls.find(call => /INSERT INTO movimientos/.test(call.sql));
  assert.deepEqual(movement.params, [4, 7, 'AUMENTO', 2, 'Conteo físico']);
  assert.deepEqual(req.events, ['inventario:actualizado']);
});

test('entrada de inventario no permite desbordar el INT firmado de MySQL', async () => {
  const { addStock } = require('../controllers/product.controller');
  const connection = makeConnection(async () => [[{ id_producto: 4, stock: MAX_INT_STOCK }], []]);
  const req = makeRequest({
    params: { id: '4' },
    body: { cantidad: '1' }
  });
  const res = makeResponse();

  await withConnection(connection, () => addStock(req, res));

  assert.equal(res.statusCode, 409);
  assert.match(res.body.error, /máximo de existencias/);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.calls.length, 1);
});

test('compra guarda venta, detalle, descuento y movimiento en una transacción', async () => {
  const connection = makeConnection(async (sql, params) => {
    if (/SELECT id_producto, nombre, precio, stock/.test(sql)) {
      return [[{ id_producto: 2, nombre: 'Martillo', precio: '12.50', stock: 8 }], []];
    }
    if (/INSERT INTO ventas/.test(sql)) return [{ insertId: 31 }, []];
    if (/INSERT INTO detalle_venta/.test(sql)) return [{ insertId: 45 }, []];
    if (/UPDATE productos SET stock = stock -/.test(sql)) return [{ affectedRows: 1 }, []];
    if (/INSERT INTO movimientos/.test(sql)) return [{ insertId: 80 }, []];
    throw new Error(`Consulta inesperada: ${sql}`);
  });
  const req = makeRequest({
    body: { nombre: 'Cliente de prueba', telefono: '4421234567', items: [
      { id_producto: '2', cantidad: '2' }
    ] }
  });
  const res = makeResponse();

  await withConnection(connection, () => createSale(req, res));

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.id_venta, 31);
  assert.equal(res.body.total, 25);
  assert.equal(connection.state.committed, 1);
  assert.equal(connection.state.rolledBack, 0);
  const detail = connection.calls.find(call => /INSERT INTO detalle_venta/.test(call.sql));
  assert.match(detail.sql, /nombre_producto/);
  assert.equal(detail.params[2], 'Martillo');
  assert.deepEqual(req.events, ['inventario:actualizado']);
});

test('compra con existencias insuficientes revierte antes de crear la venta', async () => {
  const connection = makeConnection(async sql => {
    assert.match(sql, /SELECT id_producto, nombre, precio, stock/);
    return [[{ id_producto: 2, nombre: 'Martillo', precio: '12.50', stock: 1 }], []];
  });
  const req = makeRequest({
    body: { nombre: 'Cliente de prueba', items: [
      { id_producto: '2', cantidad: '2' }
    ] }
  });
  const res = makeResponse();

  await withConnection(connection, () => createSale(req, res));

  assert.equal(res.statusCode, 409);
  assert.match(res.body.error, /No hay suficiente stock/);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.calls.length, 1);
  assert.deepEqual(req.events, []);
});
