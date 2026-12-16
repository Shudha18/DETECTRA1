const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const { errorHandler } = require('./middleware/errorHandler');
const { rateLimiter } = require('./middleware/rateLimiter');
const { requestId } = require('./middleware/requestId');
const { auditLog } = require('./middleware/audit');
const { sendError } = require('./utils/response');
const apiRoutes = require('./routes/index');

const app = express();

if (process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}

// Request correlation id: added before all other middleware
app.use(requestId);

// Security middleware
app.use(helmet({
  permissionsPolicy: {
    directives: {
      camera: [],
      microphone: [],
      // The Women Safety module captures user-initiated SOS / Safe Journey
      // locations via navigator.geolocation (Permissions-Policy: geolocation=()
      // would silently disable it). Allowed on this origin only.
      geolocation: ["'self'"],
    },
  },
}));
app.use(
  cors({
    origin: (process.env.CORS_ORIGINS || 'http://localhost:3000')
      .split(',')
      .map((s) => s.trim()),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
  })
);

// Health check — placed BEFORE rate limiter to avoid probe throttling
app.get('/health', (req, res) => {
  const mongoose = require('mongoose');
  const { isDBConnected } = require('./config/db');
  const { getFirebaseApp } = require('./config/firebase');

  const dbState = mongoose.connection.readyState;
  const dbStates = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };

  const health = {
    status: isDBConnected() ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    database: {
      status: dbStates[dbState] || 'unknown',
    },
    firebase: {
      initialized: getFirebaseApp() !== null,
    },
  };

  const statusCode = health.status === 'ok' ? 200 : 503;
  res.status(statusCode).json(health);
});

// Logging (each line correlated by request id)
morgan.token('requestId', (req) => req.requestId || '-');
app.use(morgan(':method :url :status :response-time ms reqId=:requestId', {
  skip: (req) => req.path === '/health',
}));

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Rate limiting — skip health endpoint
app.use((req, res, next) => {
  if (req.path === '/health') return next();
  return rateLimiter(req, res, next);
});

// Audit logging
app.use(auditLog);

// NOTE: uploaded files are intentionally NOT served statically. Binary content
// is streamed only through the authorized document download/preview endpoints.

// API routes
app.use('/api/v1', apiRoutes);

// API 404 handler — always return JSON so clients never receive an
// HTML body from Express that would hide the real cause of a failed
// frontend request (e.g. stale/mismatched backend deploys).
app.use('/api', (req, res) => {
  sendError(res, 'API route not found.', 404);
});

// Non-API 404 — return JSON instead of Express default HTML
app.use((req, res) => {
  sendError(res, 'Route not found.', 404);
});

// Global error handler
app.use(errorHandler);

module.exports = app;
