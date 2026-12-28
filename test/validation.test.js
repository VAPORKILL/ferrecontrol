'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_INT_STOCK,
  MAX_PRODUCT_PRICE_CENTS,
  MAX_SALE_TOTAL_CENTS,
  parseInteger,
  parseMoneyCents,
  normalizeRequiredText,
  normalizeOptionalText
} = require('../utils/validation');

test('parseInteger acepta enteros dentro del rango y rechaza formatos ambiguos', () => {
  assert.equal(parseInteger('25', 1, 100), 25);
  assert.equal(parseInteger(0, 0, MAX_INT_STOCK), 0);
  assert.equal(parseInteger('1.5', 0, 100), null);
  assert.equal(parseInteger('1e2', 0, 100), null);
  assert.equal(parseInteger('-1', 0, 100), null);
  assert.equal(parseInteger('', 0, 100), null);
  assert.equal(parseInteger(String(MAX_INT_STOCK + 1)), null);
});

test('parseMoneyCents conserva centavos y respeta DECIMAL(10,2)', () => {
  assert.equal(parseMoneyCents('120'), 12000);
  assert.equal(parseMoneyCents('120.5'), 12050);
  assert.equal(parseMoneyCents('0.09'), 9);
  assert.equal(parseMoneyCents('99999999.99'), MAX_PRODUCT_PRICE_CENTS);
  assert.equal(parseMoneyCents('100000000.00'), null);
  assert.equal(parseMoneyCents('1.234'), null);
  assert.equal(parseMoneyCents('-1.00'), null);
  assert.equal(parseMoneyCents('1e3'), null);
  assert.equal(MAX_SALE_TOTAL_CENTS, 999999999999);
});

test('validación de texto requerido y opcional aplica límites y tipos', () => {
  assert.equal(normalizeRequiredText('  Martillo  ', 30), 'Martillo');
  assert.equal(normalizeRequiredText('   ', 30), null);
  assert.equal(normalizeRequiredText('x'.repeat(31), 30), null);
  assert.deepEqual(normalizeOptionalText(undefined, 255), { valid: true, value: null });
  assert.deepEqual(normalizeOptionalText('  nota  ', 255), { valid: true, value: 'nota' });
  assert.equal(normalizeOptionalText(123, 255).valid, false);
  assert.equal(normalizeOptionalText('x'.repeat(256), 255).valid, false);
});

test('parseDateRange valida fechas reales y orden cronológico', () => {
  const { parseDateRange, parseIsoDate } = require('../utils/validation');
  assert.equal(parseIsoDate('2026-12-14'), '2026-12-14');
  assert.equal(parseIsoDate('2026-02-30'), null);
  assert.equal(parseIsoDate('14-12-2026'), null);
  assert.deepEqual(parseDateRange('2026-12-01', '2026-12-14'), {
    valid: true, from: '2026-12-01', to: '2026-12-14'
  });
  assert.equal(parseDateRange('2026-12-15', '2026-12-14').valid, false);
  assert.equal(parseDateRange('no-es-fecha', undefined).valid, false);
});

test('calculateStockAdjustment no permite existencias negativas ni desbordamientos', () => {
  const { calculateStockAdjustment } = require('../utils/validation');
  assert.equal(calculateStockAdjustment(8, 2, 'AUMENTO'), 10);
  assert.equal(calculateStockAdjustment(8, 2, 'DISMINUCION'), 6);
  assert.equal(calculateStockAdjustment(8, 9, 'DISMINUCION'), null);
  assert.equal(calculateStockAdjustment(MAX_INT_STOCK, 1, 'AUMENTO'), null);
  assert.equal(calculateStockAdjustment(8, 1, 'OTRO'), null);
});
