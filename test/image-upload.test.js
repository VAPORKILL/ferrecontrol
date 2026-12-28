'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
process.env.DB_USER = process.env.DB_USER || 'ferrecontrol_test';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'test-only-password';
process.env.DB_NAME = process.env.DB_NAME || 'ferrecontrol_test';
process.env.DB_PORT = process.env.DB_PORT || '3306';

const pool = require('../config/db');
const { detectImageMime, imageExtension } = require('../utils/image-upload');
const { uploadProductImage, deleteProductImage } = require('../controllers/product.controller');
const imageDirectory = path.join(__dirname, '..', 'uploads', 'products');

function makeResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function makeRequest({ id = '15', body = null, contentType = 'image/png' } = {}) {
  const emitted = [];
  return {
    params: { id }, body,
    headers: { 'content-type': contentType },
    app: { get: () => ({ emit: event => emitted.push(event) }) },
    emitted
  };
}

function withExecute(mock, run) {
  const original = pool.execute;
  pool.execute = mock;
  return Promise.resolve().then(run).finally(() => { pool.execute = original; });
}

const pngSample = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  Buffer.from('ferrecontrol-test-image')
]);

test('detecta firmas binarias JPEG, PNG y WebP; rechaza texto', () => {
  assert.equal(detectImageMime(pngSample), 'image/png');
  assert.equal(detectImageMime(Buffer.from([0xff, 0xd8, 0xff, 0x00])), 'image/jpeg');
  assert.equal(detectImageMime(Buffer.from('RIFFxxxxWEBPdata')), 'image/webp');
  assert.equal(detectImageMime(Buffer.from('<script>alert(1)</script>')), null);
  assert.equal(imageExtension('image/png'), 'png');
  assert.equal(imageExtension('image/jpeg'), 'jpg');
  assert.equal(imageExtension('image/webp'), 'webp');
  assert.equal(imageExtension('image/svg+xml'), null);
});

test('la carga rechaza un contenido que no es una imagen antes de consultar MySQL', async () => {
  let databaseCalled = false;
  const req = makeRequest({ body: Buffer.from('esto no es imagen') });
  const res = makeResponse();
  await withExecute(async () => { databaseCalled = true; }, async () => uploadProductImage(req, res));
  assert.equal(res.statusCode, 400);
  assert.equal(databaseCalled, false);
});

test('la carga guarda una ruta aleatoria y DELETE elimina el archivo y la referencia', async () => {
  await fs.mkdir(imageDirectory, { recursive: true });
  let storedUrl = null;
  const calls = [];
  const req = makeRequest({ body: pngSample });
  const res = makeResponse();

  await withExecute(async (sql, params) => {
    calls.push(sql.replace(/\s+/g, ' ').trim());
    if (/SELECT imagen_url FROM productos/.test(sql)) return [[{ imagen_url: storedUrl }], []];
    if (/UPDATE productos SET imagen_url = \?/.test(sql)) { storedUrl = params[0]; return [{ affectedRows: 1 }, []]; }
    if (/UPDATE productos SET imagen_url = NULL/.test(sql)) { storedUrl = null; return [{ affectedRows: 1 }, []]; }
    throw new Error(`Consulta inesperada: ${sql}`);
  }, async () => uploadProductImage(req, res));

  assert.equal(res.statusCode, 201);
  assert.match(res.body.imagen_url, /^\/uploads\/products\/[a-f0-9-]{36}\.png$/i);
  assert.deepEqual(req.emitted, ['inventario:actualizado']);
  const filename = path.basename(res.body.imagen_url);
  const savedFile = path.join(imageDirectory, filename);
  assert.deepEqual(await fs.readFile(savedFile), pngSample);
  assert.equal(calls.length, 2);

  const deleteReq = makeRequest({ body: null });
  const deleteRes = makeResponse();
  await withExecute(async (sql, params) => {
    if (/SELECT imagen_url FROM productos/.test(sql)) return [[{ imagen_url: storedUrl }], []];
    if (/UPDATE productos SET imagen_url = NULL/.test(sql)) { storedUrl = null; return [{ affectedRows: 1 }, []]; }
    throw new Error(`Consulta inesperada: ${sql}`);
  }, async () => deleteProductImage(deleteReq, deleteRes));

  assert.equal(deleteRes.statusCode, 200);
  assert.equal(storedUrl, null);
  await assert.rejects(fs.access(savedFile), { code: 'ENOENT' });
  assert.deepEqual(deleteReq.emitted, ['inventario:actualizado']);
});

