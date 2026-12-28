'use strict';

// Limitador en memoria para una instancia Node.js. Para despliegues con varias
// instancias debe sustituirse por un almacenamiento compartido (por ejemplo Redis).
function createRateLimiter({ windowMs, max, message }) {
  if (!Number.isInteger(windowMs) || windowMs <= 0 ||
      !Number.isInteger(max) || max <= 0) {
    throw new TypeError('Configuración de rate limit no válida.');
  }

  const requests = new Map();
  let requestCounter = 0;

  return function rateLimit(req, res, next) {
    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    let entry = requests.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      requests.set(key, entry);
    }

    entry.count += 1;

    // Limpieza periódica y límite de memoria para evitar acumular claves antiguas.
    requestCounter += 1;
    if (requestCounter % 100 === 0 || requests.size > 5000) {
      for (const [storedKey, storedEntry] of requests) {
        if (storedEntry.resetAt <= now) requests.delete(storedKey);
      }
    }
    if (requests.size > 10000) {
      const oldestKey = requests.keys().next().value;
      if (oldestKey !== undefined && oldestKey !== key) requests.delete(oldestKey);
    }

    if (entry.count > max) {
      const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({ error: message || 'Demasiadas solicitudes. Intenta más tarde.' });
    }

    return next();
  };
}

module.exports = { createRateLimiter };
