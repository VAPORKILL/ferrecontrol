'use strict';

const express = require('express');
const router = express.Router();
const { requireWorker } = require('../middleware/auth');
const { createSale, listSales, getSaleDetail } = require('../controllers/sale.controller');
const { createRateLimiter } = require('../middleware/rate-limit');

const saleLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Se registraron demasiados intentos de compra desde esta conexión. Intenta más tarde.'
});

router.post('/', saleLimiter, createSale); // compra pública de invitado
router.get('/', requireWorker, listSales); // historial privado del trabajador
router.get('/:id', requireWorker, getSaleDetail); // detalle privado de la venta

module.exports = router;
