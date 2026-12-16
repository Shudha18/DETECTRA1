const jwt = require('jsonwebtoken');
const { sendError } = require('../utils/response');
const logger = require('../utils/logger');
const User = require('../models/User');
const auditService = require('../services/audit.service');
const { SECURITY_EVENTS, SEVERITY } = require('../utils/constants');

const auditTokenFailure = (req, reason) => {
  try {
    const write = auditService.logNoWait || auditService.log;
    const returned = write.call(
      auditService,
      SECURITY_EVENTS.TOKEN_FAILURE,
      null,
      'Auth',
      null,
      { path: (req && req.originalUrl) || null, reason },
      req,
      { severity: SEVERITY.MEDIUM, result: 'FAILURE' }
    );
    if (returned && typeof returned.catch === 'function') {
      returned.catch((err) => logger.error(`Audit log error: ${err.message}`));
    }
  } catch (err) {
    logger.error(`Audit log error: ${err.message}`);
  }
};

const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ')
    ? authHeader.split(' ')[1]
    : null;

  if (!token) {
    return sendError(res, 'Access denied. No token provided.', 401);
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    req.user = decoded;
    next();
  } catch (error) {
    logger.error(`Token verification failed: ${error.message}`);
    auditTokenFailure(req, error.name === 'TokenExpiredError' ? 'expired_access_token' : 'invalid_access_token');
    return sendError(res, 'Invalid or expired token.', 401);
  }
};

const verifyFirebaseToken = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ')
    ? authHeader.split(' ')[1]
    : null;

  if (!token) {
    return sendError(res, 'Access denied. No token provided.', 401);
  }

  try {
    const { getFirebaseApp } = require('../config/firebase');
    const firebaseApp = getFirebaseApp();

    if (!firebaseApp) {
      return sendError(res, 'Firebase not configured.', 500);
    }

    const { getAuth } = require('firebase-admin/auth');
    const decodedToken = await getAuth().verifyIdToken(token);

    const user = await User.findOne({ firebaseUid: decodedToken.uid });
    if (!user) {
      return sendError(res, 'User not found. Please register first.', 401);
    }

    if (!user.isActive) {
      return sendError(res, 'Account has been deactivated.', 403);
    }

    req.user = {
      id: user._id,
      uid: decodedToken.uid,
      email: decodedToken.email,
      role: user.role,
      permissions: user.permissions,
      name: user.name,
    };
    next();
  } catch (error) {
    logger.error(`Firebase token verification failed: ${error.message}`);
    auditTokenFailure(req, 'invalid_firebase_token');
    return sendError(res, 'Invalid or expired token.', 401);
  }
};

const authenticate = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ')
    ? authHeader.split(' ')[1]
    : null;

  if (!token) {
    return sendError(res, 'Access denied. No token provided.', 401);
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });

    // 30-day refresh tokens must never be usable as access tokens, otherwise
    // their long-lived window silently widens the exposure of every protected
    // endpoint (access tokens are capped at JWT_EXPIRE / 24h).
    if (decoded.type === 'refresh') {
      auditTokenFailure(req, 'refresh_token_used_as_access_token');
      return sendError(res, 'Invalid or expired token.', 401);
    }

    const user = await User.findById(decoded.id).select('+refreshTokens');
    if (!user) {
      return sendError(res, 'User not found.', 401);
    }

    if (!user.isActive) {
      return sendError(res, 'Account has been deactivated.', 403);
    }

    req.user = {
      id: user._id,
      email: user.email,
      role: user.role,
      permissions: user.permissions,
      name: user.name,
    };
    return next();
  } catch (jwtError) {
    if (jwtError.name === 'JsonWebTokenError' || jwtError.name === 'TokenExpiredError') {
      // Only fall through to Firebase verification when Firebase is actually
      // configured. Otherwise the token cannot be authenticated at all, so we
      // fail closed with 401 instead of leaking that Firebase is unconfigured.
      const { getFirebaseApp } = require('../config/firebase');
      if (getFirebaseApp()) {
        return verifyFirebaseToken(req, res, next);
      }
      auditTokenFailure(req, 'invalid_access_token');
      return sendError(res, 'Invalid or expired token.', 401);
    }
    logger.error(`Auth error: ${jwtError.message}`);
    auditTokenFailure(req, 'auth_middleware_error');
    return sendError(res, 'Authentication failed.', 401);
  }
};

module.exports = { authenticateToken, verifyFirebaseToken, authenticate };
