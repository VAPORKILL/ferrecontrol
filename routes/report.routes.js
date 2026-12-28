'use strict';

const express = require('express');
const router = express.Router();
const { requireWorker } = require('../middleware/auth');
const { getSummary } = require('../controllers/report.controller');

router.get('/resumen', requireWorker, getSummary);

module.exports = router;
