const { sendError } = require('../utils/response');

exports.shareResource = async (req, res, next) => {
  try {
    return sendError(res, 'Sharing is not implemented in this build.', 501);
  } catch (error) {
    next(error);
  }
};

exports.getResourceShares = async (req, res, next) => {
  try {
    return sendError(res, 'Sharing is not implemented in this build.', 501);
  } catch (error) {
    next(error);
  }
};

exports.revokeShare = async (req, res, next) => {
  try {
    return sendError(res, 'Sharing is not implemented in this build.', 501);
  } catch (error) {
    next(error);
  }
};