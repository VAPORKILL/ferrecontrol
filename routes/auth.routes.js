'use strict';

const express = require('express');
const router = express.Router();
const { login, me, logout } = require('../controllers/auth.controller');
const { requireWorker } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rate-limit');

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Se realizaron demasiados intentos de inicio de sesión. Intenta en 15 minutos.'
});

router.post('/login', loginLimiter, login);
router.get('/me', requireWorker, me);
router.post('/logout', logout);

module.exports = router;
