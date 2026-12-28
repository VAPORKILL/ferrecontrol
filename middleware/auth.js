'use strict';

const jwt = require('jsonwebtoken');
require('dotenv').config();

// Comprueba el JWT enviado en la cookie HttpOnly.
function requireWorker(req, res, next) {
  const token = req.cookies?.ferre_token;

  if (!token) {
    return res.status(401).json({ error: 'Inicia sesión como trabajador.' });
  }

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET, {
      issuer: 'ferrecontrol',
      audience: 'ferrecontrol-workers'
    });

    if (req.user.rol !== 'TRABAJADOR' || !Number.isInteger(req.user.id)) {
      return res.status(403).json({ error: 'No tienes permiso para esta operación.' });
    }

    return next();
  } catch {
    return res.status(401).json({ error: 'La sesión expiró o no es válida.' });
  }
}

module.exports = { requireWorker };
