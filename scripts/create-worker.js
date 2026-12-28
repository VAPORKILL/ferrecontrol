'use strict';

require('dotenv').config();
const readline = require('readline/promises');
const { stdin: input, stdout: output } = require('process');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');

function validEmail(value) {
  return typeof value === 'string' && value.length <= 150 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function askWorkerData() {
  const rl = readline.createInterface({ input, output });
  try {
    const nombre = (await rl.question('Nombre del trabajador: ')).trim();
    const correo = (await rl.question('Correo: ')).trim().toLowerCase();
    const password = await rl.question('Contraseña (8 a 72 bytes): ');

    if (!nombre || nombre.length > 100 || !validEmail(correo) ||
        password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
      throw new Error('Datos no válidos. Revisa nombre, correo y longitud de contraseña.');
    }
    return { nombre, correo, password };
  } finally {
    rl.close();
  }
}

async function createWorker() {
  try {
    const { nombre, correo, password } = await askWorkerData();
    const passwordHash = await bcrypt.hash(password, 12);

    await pool.execute(
      `INSERT INTO usuarios (nombre, correo, password_hash, rol)
       VALUES (?, ?, ?, 'TRABAJADOR')`,
      [nombre, correo, passwordHash]
    );

    console.log(`Trabajador ${correo} creado correctamente.`);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      console.error('No se pudo crear el trabajador: ya existe una cuenta con ese correo.');
    } else {
      console.error('No se pudo crear el trabajador:', error.message);
    }
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

createWorker();
