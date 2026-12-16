const logger = require('../utils/logger');

const auditLog = (req, res, next) => {
  const logEntry = {
    method: req.method,
    originalUrl: req.originalUrl,
    userId: req.user ? req.user.id || req.user.uid : null,
    userRole: req.user ? req.user.role : null,
    timestamp: new Date().toISOString(),
    ipAddress: req.ip || req.connection.remoteAddress,
    userAgent: req.get('User-Agent'),
    requestId: req.requestId,
  };

  logger.info('Audit log', logEntry);
  next();
};

module.exports = { auditLog };