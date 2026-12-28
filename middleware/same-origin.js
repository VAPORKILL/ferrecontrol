'use strict';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Defensa CSRF por origen: los navegadores incluyen Origin en las solicitudes
// que modifican datos. También se rechaza explícitamente Fetch Metadata cross-site.
function sameOriginMutation(req, res, next) {
  if (SAFE_METHODS.has(req.method.toUpperCase())) return next();

  const fetchSite = String(req.get('sec-fetch-site') || '').toLowerCase();
  if (fetchSite === 'cross-site') {
    return res.status(403).json({ error: 'Solicitud de otro sitio bloqueada.' });
  }

  const origin = req.get('origin');
  if (!origin) return next(); // Permite clientes no navegador; no hay cookie adjunta implícita.

  try {
    const parsedOrigin = new URL(origin);
    const requestHost = String(req.get('host') || '').toLowerCase();
    if (!['http:', 'https:'].includes(parsedOrigin.protocol) ||
        parsedOrigin.host.toLowerCase() !== requestHost) {
      return res.status(403).json({ error: 'Origen no permitido.' });
    }
  } catch {
    return res.status(403).json({ error: 'Origen no válido.' });
  }

  return next();
}

module.exports = { sameOriginMutation };
