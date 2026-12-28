'use strict';

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');

const EMAIL_MAX_LENGTH = 150;
const PASSWORD_MAX_BYTES = 72; // límite efectivo de bcrypt.
// reducir diferencias de tiempo que faciliten enumerar cuentas.
const DUMMY_PASSWORD_HASH = '$2b$12$fLHPUw3s9fdkAbIxYYL/Tu12oBKp/vxRZJNW3GAD4aJQyXC8adyxC';
const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  path: '/',
  secure: process.env.NODE_ENV === 'production',
  maxAge: 8 * 60 * 60 * 1000
};

function isValidEmail(value) {
  return typeof value === 'string' && value.length <= EMAIL_MAX_LENGTH &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

// Inicia la sesión de un trabajador registrado.
async function login(req, res) {
  try {
    const { correo, password } = req.body || {};

    if (!isValidEmail(correo) || typeof password !== 'string' ||
        !password || Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
      return res.status(400).json({ error: 'Escribe un correo válido y una contraseña válida.' });
    }

    const [rows] = await pool.execute(
      'SELECT id_usuario, nombre, correo, password_hash, rol, activo FROM usuarios WHERE correo = ?',
      [correo.trim().toLowerCase()]
    );

    const trabajador = rows[0];
    const hashToCompare = trabajador?.password_hash || DUMMY_PASSWORD_HASH;
    const passwordCorrecta = await bcrypt.compare(password, hashToCompare);
    if (!trabajador || !trabajador.activo || !passwordCorrecta) {
      return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
    }

    const token = jwt.sign(
      {
        id: Number(trabajador.id_usuario),
        nombre: trabajador.nombre,
        correo: trabajador.correo,
        rol: trabajador.rol
      },
      process.env.JWT_SECRET,
      {
        expiresIn: '8h',
        issuer: 'ferrecontrol',
        audience: 'ferrecontrol-workers'
      }
    );

    res.cookie('ferre_token', token, COOKIE_OPTIONS);

    return res.json({
      mensaje: 'Sesión iniciada.',
      usuario: {
        id: trabajador.id_usuario,
        nombre: trabajador.nombre,
        correo: trabajador.correo,
        rol: trabajador.rol
      }
    });
  } catch (error) {
    console.error('Error en login:', error);
    return res.status(500).json({ error: 'No se pudo iniciar sesión.' });
  }
}

// Devuelve los datos básicos del trabajador autenticado.
function me(req, res) {
  return res.json({ usuario: req.user });
}

// Elimina la cookie de sesión del navegador.
function logout(req, res) {
  res.clearCookie('ferre_token', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production'
  });
  return res.json({ mensaje: 'Sesión cerrada.' });
}

module.exports = { login, me, logout, isValidEmail };
