const breakglassService = require('../services/breakglass.service');
const { sendSuccess, sendError } = require('../utils/response');
const logger = require('../utils/logger');

exports.requestBreakGlass = async (req, res, next) => {
  try {
    const { reason, scope } = req.body;
    if (!reason || !scope) {
      return sendError(res, 'Reason and scope are required', 400);
    }
    const result = await breakglassService.requestBreakGlass(req.user, { reason, scope }, req);
    return sendSuccess(res, result, 'Break-glass request recorded');
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    logger.error(`Break-glass request error: ${error.message}`);
    next(error);
  }
};

exports.listRequests = async (req, res, next) => {
  try {
    const { status, actorId, page, limit } = req.query;
    const result = await breakglassService.listRequests({ status, actorId }, { page, limit });
    return sendSuccess(res, result, 'Break-glass requests retrieved');
  } catch (error) {
    logger.error(`List break-glass error: ${error.message}`);
    next(error);
  }
};

exports.decide = async (req, res, next) => {
  try {
    const { decision, durationMinutes, notes } = req.body;
    if (!['APPROVE', 'DENY'].includes(decision)) {
      return sendError(res, 'Decision must be APPROVE or DENY', 400);
    }
    const result = await breakglassService.decide(
      req.params.requestId,
      req.user,
      decision,
      durationMinutes,
      notes,
      req
    );
    return sendSuccess(res, result, 'Break-glass request updated');
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    logger.error(`Break-glass decide error: ${error.message}`);
    next(error);
  }
};

exports.revoke = async (req, res, next) => {
  try {
    const result = await breakglassService.revoke(req.params.requestId, req.user, req);
    return sendSuccess(res, result, 'Break-glass request revoked');
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    logger.error(`Break-glass revoke error: ${error.message}`);
    next(error);
  }
};