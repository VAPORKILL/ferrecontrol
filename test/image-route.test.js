'use strict';

process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
process.env.DB_USER = process.env.DB_USER || 'ferrecontrol_test';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'test-only-password';
process.env.DB_NAME = process.env.DB_NAME || 'ferrecontrol_test';
process.env.DB_PORT = process.env.DB_PORT || '3306';
process.env.JWT_SECRET = 'ferrecontrol-test-secret-at-least-32-characters';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const productRoutes = require('../routes/product.routes');

const pngSample = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  Buffer.from('route-test')
]);
const uploadDirectory = path.join(__dirname, '..', 'uploads', 'products');

test('la ruta PUT de imagen acepta binario solo con sesión de trabajador', async () => {
  const originalExecute = pool.execute;
  let imageUrl = null;
  pool.execute = async (sql, params) => {
    if (/SELECT imagen_url FROM productos/.test(sql)) return [[{ imagen_url: imageUrl }], []];
    if (/UPDATE productos SET imagen_url = \?/.test(sql)) { imageUrl = params[0]; return [{ affectedRows: 1 }, []]; }
    if (/UPDATE productos SET imagen_url = NULL/.test(sql)) { imageUrl = null; return [{ affectedRows: 1 }, []]; }
    throw new Error(`Consulta no esperada: ${sql}`);
  };

  const app = express();
  app.use(cookieParser());
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/productos', productRoutes);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const token = jwt.sign({ id: 7, rol: 'TRABAJADOR' }, process.env.JWT_SECRET, {
    issuer: 'ferrecontrol', audience: 'ferrecontrol-workers', expiresIn: '5m'
  });

  try {
    const denied = await fetch(`${baseUrl}/api/productos/15/imagen`, {
      method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: pngSample
    });
    assert.equal(denied.status, 401);

    const uploaded = await fetch(`${baseUrl}/api/productos/15/imagen`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png', Cookie: `ferre_token=${token}` },
      body: pngSample
    });
    assert.equal(uploaded.status, 201);
    const uploadedBody = await uploaded.json();
    assert.match(uploadedBody.imagen_url, /^\/uploads\/products\/[a-f0-9-]{36}\.png$/i);

    const filename = path.basename(uploadedBody.imagen_url);
    const savedPath = path.join(uploadDirectory, filename);
    assert.deepEqual(await fs.readFile(savedPath), pngSample);

    const oversized = await fetch(`${baseUrl}/api/productos/15/imagen`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png', Cookie: `ferre_token=${token}` },
      body: Buffer.alloc(3 * 1024 * 1024 + 1, 0)
    });
    assert.equal(oversized.status, 413);

    const deleted = await fetch(`${baseUrl}/api/productos/15/imagen`, {
      method: 'DELETE', headers: { Cookie: `ferre_token=${token}` }
    });
    assert.equal(deleted.status, 200);
    await assert.rejects(fs.access(savedPath), { code: 'ENOENT' });
  } finally {
    await new Promise(resolve => server.close(resolve));
    pool.execute = originalExecute;
  }
});
