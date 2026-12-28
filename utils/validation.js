'use strict';

const MAX_INT_STOCK = 2_147_483_647;
const MAX_PRODUCT_PRICE_CENTS = 9_999_999_999; // DECIMAL(10,2)
const MAX_SALE_TOTAL_CENTS = 999_999_999_999; // DECIMAL(12,2)

function parseInteger(value, min = 0, max = MAX_INT_STOCK) {
  let number;

  if (typeof value === 'number') {
    number = value;
  } else if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    number = Number(value.trim());
  } else {
    return null;
  }

  return Number.isSafeInteger(number) && number >= min && number <= max
    ? number
    : null;
}

function parseMoneyCents(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;

  const raw = String(value).trim();
  // DECIMAL(10,2): máximo 8 dígitos enteros y 2 decimales.
  if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(raw)) return null;

  const [whole, fraction = ''] = raw.split('.');
  const cents = Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
  return Number.isSafeInteger(cents) && cents <= MAX_PRODUCT_PRICE_CENTS
    ? cents
    : null;
}

function normalizeRequiredText(value, maxLength) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= maxLength
    ? normalized
    : null;
}

function normalizeOptionalText(value, maxLength) {
  if (value === undefined || value === null) return { valid: true, value: null };
  if (typeof value !== 'string') return { valid: false, value: null };

  const normalized = value.trim();
  if (normalized.length > maxLength) return { valid: false, value: null };
  return { valid: true, value: normalized || null };
}

function parseOptionalId(value) {
  if (value === undefined || value === null || value === '') return null;
  return parseInteger(value, 1, 4_294_967_295);
}

function parseIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? value
    : null;
}

function calculateStockAdjustment(currentStock, quantity, direction) {
  if (!Number.isInteger(currentStock) || currentStock < 0 || currentStock > MAX_INT_STOCK ||
      !Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_INT_STOCK) return null;
  if (direction === 'AUMENTO') {
    return currentStock <= MAX_INT_STOCK - quantity ? currentStock + quantity : null;
  }
  if (direction === 'DISMINUCION') {
    return currentStock >= quantity ? currentStock - quantity : null;
  }
  return null;
}

function parseDateRange(fromValue, toValue) {
  const from = fromValue === undefined || fromValue === '' ? null : parseIsoDate(fromValue);
  const to = toValue === undefined || toValue === '' ? null : parseIsoDate(toValue);
  const fromProvided = fromValue !== undefined && fromValue !== '';
  const toProvided = toValue !== undefined && toValue !== '';
  const valid = (!fromProvided || from !== null) && (!toProvided || to !== null) &&
    (!from || !to || from <= to);
  return { valid, from, to };
}

module.exports = {
  MAX_INT_STOCK,
  MAX_PRODUCT_PRICE_CENTS,
  MAX_SALE_TOTAL_CENTS,
  parseInteger,
  parseMoneyCents,
  normalizeRequiredText,
  normalizeOptionalText,
  parseOptionalId,
  parseIsoDate,
  parseDateRange,
  calculateStockAdjustment
};
