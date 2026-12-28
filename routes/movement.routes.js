'use strict';

const express = require('express');
const router = express.Router();
const { requireWorker } = require('../middleware/auth');
const { listMovements } = require('../controllers/movement.controller');

router.get('/', requireWorker, listMovements);

module.exports = router;
