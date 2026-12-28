'use strict';

const mysql = require('mysql2/promise');
require('dotenv').config();

const required = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'];
const missing = required.filter(key => !process.env[key] || !process.env[key].trim());
if (missing.length) {
  throw new Error(`Faltan variables de configuración de MySQL: ${missing.join(', ')}.`);
}

const isProduction = process.env.NODE_ENV === 'production';
const dbPort = Number(process.env.DB_PORT || 3306);
if (!Number.isInteger(dbPort) || dbPort < 1 || dbPort > 65535) {
  throw new Error('DB_PORT debe ser un puerto válido entre 1 y 65535.');
}
const allowPublicKeyRetrieval = !isProduction &&
  process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true';

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: dbPort,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  connectTimeout: 10000,
  // Los DECIMAL se conservan como cadenas para evitar conversiones binarias
  // implícitas de importes monetarios.
  decimalNumbers: false,
  ...(allowPublicKeyRetrieval ? { allowPublicKeyRetrieval: true } : {})
});

module.exports = pool;
