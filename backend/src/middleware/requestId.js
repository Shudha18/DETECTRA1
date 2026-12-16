const crypto = require('crypto');

const requestId = (req, res, next) => {
  const existing = req.headers['x-request-id'];
  const requestIdValue =
    existing && /^[A-Za-z0-9_-]{8,80}$/.test(existing)
      ? existing
      : `REQ-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

  req.requestId = requestIdValue;
  res.locals.requestId = requestIdValue;
  res.set('X-Request-Id', requestIdValue);
  next();
};

module.exports = { requestId };