'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sameOriginMutation } = require('../middleware/same-origin');
const { createRateLimiter } = require('../middleware/rate-limit');

function makeResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    set(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function runOriginCheck({ method = 'POST', headers = {} } = {}) {
  const req = {
    method,
    headers,
    get(name) { return headers[name.toLowerCase()] || headers[name] || undefined; }
  };
  const res = makeResponse();
  let nextCalled = false;
  sameOriginMutation(req, res, () => { nextCalled = true; });
  return { res, nextCalled };
}

test('la protección CSRF acepta mismo origen y métodos seguros', () => {
  assert.equal(runOriginCheck({
    headers: { origin: 'http://localhost:3000', host: 'localhost:3000' }
  }).nextCalled, true);
  assert.equal(runOriginCheck({ method: 'GET' }).nextCalled, true);
});

test('la protección CSRF rechaza origen distinto y Fetch Metadata cross-site', () => {
  const foreign = runOriginCheck({
    headers: { origin: 'https://malicioso.example', host: 'localhost:3000' }
  });
  assert.equal(foreign.nextCalled, false);
  assert.equal(foreign.res.statusCode, 403);

  const crossSite = runOriginCheck({
    headers: { 'sec-fetch-site': 'cross-site', host: 'localhost:3000' }
  });
  assert.equal(crossSite.nextCalled, false);
  assert.equal(crossSite.res.statusCode, 403);
});

test('el limitador responde 429 después del máximo permitido', () => {
  const originalNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 2 });
    const req = { ip: '127.0.0.1', socket: {} };
    let nextCount = 0;

    for (let i = 0; i < 2; i += 1) {
      const res = makeResponse();
      limiter(req, res, () => { nextCount += 1; });
      assert.equal(res.statusCode, 200);
    }

    const blocked = makeResponse();
    limiter(req, blocked, () => { nextCount += 1; });
    assert.equal(blocked.statusCode, 429);
    assert.equal(nextCount, 2);
    assert.ok(Number(blocked.headers['Retry-After']) > 0);

    now += 61_000;
    const reset = makeResponse();
    limiter(req, reset, () => { nextCount += 1; });
    assert.equal(reset.statusCode, 200);
    assert.equal(nextCount, 3);
  } finally {
    Date.now = originalNow;
  }
});

test('los encabezados de seguridad se aplican antes de responder', () => {
  const { securityHeaders } = require('../middleware/security-headers');
  const headers = {};
  let nextCalled = false;
  securityHeaders({}, {
    setHeader(name, value) { headers[name] = value; }
  }, () => { nextCalled = true; });

  assert.equal(nextCalled, true);
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.match(headers['Content-Security-Policy'], /default-src 'self'/);
  assert.match(headers['Content-Security-Policy'], /frame-ancestors 'none'/);
});
