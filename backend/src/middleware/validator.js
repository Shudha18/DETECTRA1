const { validationResult } = require('express-validator');
const { sendError } = require('../utils/response');

const validate = (schemas) => {
  return async (req, res, next) => {
    // Run all validation chains
    for (const schema of schemas) {
      await schema.run(req);
    }

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return sendError(res, 'Validation failed', 400, errors.array());
    }

    next();
  };
};

module.exports = { validate };
