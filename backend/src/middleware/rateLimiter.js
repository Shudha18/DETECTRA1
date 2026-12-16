const { sendError } = require('../utils/response');

const createRateLimiter = (options = {}) => {
  const {
    windowMs = 15 * 60 * 1000,
    maxRequests = 100,
    message = 'Too many requests, please try again later.',
    keyGenerator,
    skip,
  } = options;

  const store = new Map();

  return (req, res, next) => {
    try {
      if (skip && skip(req)) return next();

      const ip = req.ip || (req.connection && req.connection.remoteAddress) || 'unknown';
      const key = keyGenerator ? `${ip}:${keyGenerator(req)}` : ip;
      const now = Date.now();

      let entry = store.get(key);
      if (!entry || now >= entry.resetTime) {
        entry = { count: 0, resetTime: now + windowMs };
        store.set(key, entry);
      }
      entry.count += 1;

      if (store.size > 2000) {
        for (const [k, e] of store) {
          if (now >= e.resetTime) store.delete(k);
        }
      }

      res.set('X-RateLimit-Limit', maxRequests);

      if (entry.count > maxRequests) {
        res.set('X-RateLimit-Remaining', 0);
        return sendError(res, message, 429);
      }

      res.set('X-RateLimit-Remaining', Math.max(0, maxRequests - entry.count));
      next();
    } catch (error) {
      next();
    }
  };
};

const rateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 500,
});

/**
 * Key the auth limiter on whichever identifier the caller actually sent.
 *
 * The Women Safety entry point posts `identifier` (a mobile number OR an email),
 * not `email`. Keying on `req.body.email` alone would therefore bucket EVERY
 * safety sign-in under the empty string, so 20 unrelated women signing in would
 * exhaust one shared counter and lock out everyone — including the very people
 * trying to reach safety features. Each distinct account must have its own
 * bucket.
 */
const authRateKey = (req) => {
  const body = (req && req.body) || {};
  const identifier = body.email || body.identifier;
  if (!identifier) return '';
  const value = String(identifier).trim().toLowerCase();
  if (value.includes('@')) return value;
  // Digits only, so reformatting a number cannot buy a fresh bucket.
  const digits = value.replace(/\D/g, '');
  return digits.length >= 7 ? `phone:${digits.slice(-10)}` : value;
};

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: 'Too many authentication attempts. Please try again later.',
  keyGenerator: authRateKey,
});

const aiLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 60,
  message: 'Too many AI processing requests. Please try again later.',
});

const uploadLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 100,
  message: 'Too many upload requests. Please try again later.',
});

const downloadLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 200,
  message: 'Too many download requests. Please try again later.',
});

const adminLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 300,
  message: 'Too many administrative requests. Please try again later.',
});

module.exports = {
  rateLimiter,
  createRateLimiter,
  authLimiter,
  aiLimiter,
  uploadLimiter,
  downloadLimiter,
  adminLimiter,
};