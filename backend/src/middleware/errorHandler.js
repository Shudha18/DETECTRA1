const logger = require('../utils/logger');
const multer = require('multer');

const errorHandler = (err, req, res, next) => {
  logger.error(err.message, { stack: err.stack, path: req.originalUrl });

  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';

  if (err instanceof multer.MulterError) {
    statusCode = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    message = err.code === 'LIMIT_FILE_SIZE'
      ? 'File exceeds the maximum allowed size of 50 MB.'
      : `Upload rejected: ${err.message}`;
  }

  // In production, hide internal error details for non-HTTP errors
  if (process.env.NODE_ENV === 'production' && statusCode === 500 && !err.statusCode) {
    message = 'An unexpected error occurred. Please try again later.';
  }

  const response = {
    success: false,
    message,
    statusCode,
  };

  // Structured business-rule failures (e.g. blocked closure) pass through a
  // machine-readable `code` plus a `blockers` array so clients can surface the
  // exact unmet requirements instead of only a generic message.
  if (err && err.code) {
    response.code = err.code;
  }
  if (err && Array.isArray(err.blockers) && err.blockers.length > 0) {
    response.blockers = err.blockers;
  }

  if (req && req.requestId) {
    response.requestId = req.requestId;
  }

  if (process.env.NODE_ENV === 'development') {
    response.stack = err.stack;
  }

  res.status(statusCode).json(response);
};

module.exports = { errorHandler };
