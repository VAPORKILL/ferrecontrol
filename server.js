'use strict';

require('dotenv').config();
const path = require('path');
const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const { Server } = require('socket.io');
const pool = require('./config/db');
const { sameOriginMutation } = require('./middleware/same-origin');
const { securityHeaders } = require('./middleware/security-headers');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.disable('x-powered-by');
app.set('io', io);

// Encabezados defensivos y protección CSRF basada en origen.
app.use(securityHeaders);
app.use(sameOriginMutation);
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

// Archivos estáticos de la aplicación.
app.use('/uploads/products', express.static(path.join(__dirname, 'uploads', 'products'), {
  dotfiles: 'deny',
  index: false,
  etag: true,
  maxAge: process.env.NODE_ENV === 'production' ? '7d' : 0,
  fallthrough: true
}));

app.use(express.static(path.join(__dirname, 'public'), {
  dotfiles: 'deny',
  index: 'index.html',
  etag: true,
  maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0
}));

// Rutas de la API.
app.use('/api/auth', require('./routes/auth.routes'));
app.use('/api/productos', require('./routes/product.routes'));
app.use('/api/ventas', require('./routes/sale.routes'));
app.use('/api/movimientos', require('./routes/movement.routes'));
app.use('/api/reportes', require('./routes/report.routes'));

app.get('/api/health', (req, res) => {
  return res.json({ estado: 'ok', aplicacion: 'FerreControl' });
});

app.use('/api', (req, res) => {
  return res.status(404).json({ error: 'Ruta de API no encontrada.' });
});

io.on('connection', socket => {
  console.log('Navegador conectado en tiempo real:', socket.id);
});

// Errores de parser/solicitud conservan un código 4xx sin filtrar detalles internos.
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);

  const candidateStatus = Number(error.status || error.statusCode);
  const status = Number.isInteger(candidateStatus) && candidateStatus >= 400 && candidateStatus < 500
    ? candidateStatus
    : 500;

  if (status >= 500) console.error('Error interno de solicitud:', error);
  const message = status === 413
    ? 'El cuerpo de la solicitud es demasiado grande.'
    : status === 400
      ? 'La solicitud contiene JSON no válido.'
      : 'Ocurrió un error interno.';
  return res.status(status).json({ error: message });
});

const rawPort = process.env.PORT || '3000';
const PORT = Number(rawPort);

function validateEnvironment() {
  const secret = process.env.JWT_SECRET || '';
  const placeholderPatterns = /(cambia|change|example|replace|secret|privada|private)/i;

  if (secret.length < 32 || placeholderPatterns.test(secret)) {
    throw new Error('JWT_SECRET debe ser un secreto aleatorio de al menos 32 caracteres.');
  }
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error('PORT debe ser un puerto válido entre 1 y 65535.');
  }
  if (process.env.NODE_ENV === 'production' && process.env.DB_USER === 'root') {
    throw new Error('En producción configura un usuario MySQL exclusivo para FerreControl.');
  }
  if (process.env.NODE_ENV === 'production' &&
      process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true') {
    throw new Error('DB_ALLOW_PUBLIC_KEY_RETRIEVAL no está permitido en producción.');
  }
}

async function validateDatabaseSchema() {
  try {
    // Comprueba las columnas requeridas por el esquema nuevo. Evita iniciar contra una base antigua o incompleta.
    await pool.query('SELECT sentido_ajuste FROM movimientos LIMIT 0');
    await pool.query('SELECT nombre_producto FROM detalle_venta LIMIT 0');
    await pool.query('SELECT imagen_url FROM productos LIMIT 0');
  } catch (error) {
    if (['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(error.code)) {
      throw new Error('El esquema MySQL está incompleto. Prepara una base nueva con el script externo Preparar_MySQL_FerreControl.ps1 y vuelve a iniciar la aplicación.');
    }
    throw error;
  }
}

async function startServer() {
  try {
    validateEnvironment();
    await pool.query('SELECT 1');
    await validateDatabaseSchema();
    console.log('Conexión con MySQL y esquema correctos.');

    server.listen(PORT, '0.0.0.0', () => {
      console.log(`FerreControl está listo en http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('No se pudo iniciar FerreControl:', error.message);
    await pool.end().catch(() => {});
    process.exit(1);
  }
}

function shutdown(signal) {
  console.log(`Señal ${signal} recibida. Cerrando FerreControl...`);
  server.close(async () => {
    await pool.end().catch(error => console.error('Error cerrando MySQL:', error.message));
    process.exit(0);
  });
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

startServer();
