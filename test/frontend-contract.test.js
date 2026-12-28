'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

function idsIn(html) {
  return [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]);
}

function referencedIds(js) {
  const ids = new Set();
  for (const match of js.matchAll(/\$\(["']#([\w-]+)["']\)/g)) ids.add(match[1]);
  for (const match of js.matchAll(/getElementById\(["']([\w-]+)["']\)/g)) ids.add(match[1]);
  return ids;
}

test('el JavaScript del catálogo solo referencia IDs existentes y únicos', () => {
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
  const ids = idsIn(html);
  assert.equal(new Set(ids).size, ids.length, 'public/index.html contiene IDs duplicados');
  const missing = [...referencedIds(js)].filter(id => !ids.includes(id));
  assert.deepEqual(missing, []);
});

test('el JavaScript del panel solo referencia IDs existentes y únicos', () => {
  const html = fs.readFileSync(path.join(root, 'public/trabajador.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'public/js/trabajador.js'), 'utf8');
  const ids = idsIn(html);
  assert.equal(new Set(ids).size, ids.length, 'public/trabajador.html contiene IDs duplicados');
  const missing = [...referencedIds(js)].filter(id => !ids.includes(id));
  assert.deepEqual(missing, []);
});

test('las pantallas no dependen de scripts ni manejadores inline', () => {
  for (const file of ['public/index.html', 'public/trabajador.html']) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/i, `${file} contiene script inline`);
    assert.doesNotMatch(html, /\son(?:click|load|submit|error|change)\s*=/i, `${file} contiene handler inline`);
  }
});
