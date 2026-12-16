const securityAlertService = require('../services/securityAlert.service');
const { reportSecurityConfig } = require('../utils/securityConfig');
const { sendSuccess, sendError } = require('../utils/response');
const logger = require('../utils/logger');

exports.getConfig = async (req, res, next) => {
  try {
    return sendSuccess(res, reportSecurityConfig(), 'Security configuration report');
  } catch (error) {
    logger.error(`Security config error: ${error.message}`);
    next(error);
  }
};

exports.getAlerts = async (req, res, next) => {
  try {
    const { status, severity, type, actorId, from, to, page, limit } = req.query;
    const result = await securityAlertService.getAlerts(
      { status, severity, type, actorId, from, to },
      { page, limit }
    );
    return sendSuccess(res, result, 'Security alerts retrieved');
  } catch (error) {
    logger.error(`Get security alerts error: ${error.message}`);
    next(error);
  }
};

exports.acknowledgeAlert = async (req, res, next) => {
  try {
    const alert = await securityAlertService.acknowledge(req.params.id, req.user, req);
    return sendSuccess(res, alert, 'Security alert acknowledged');
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    logger.error(`Acknowledge alert error: ${error.message}`);
    next(error);
  }
};

exports.resolveAlert = async (req, res, next) => {
  try {
    const { resolution } = req.body;
    const alert = await securityAlertService.resolve(req.params.id, req.user, resolution, req);
    return sendSuccess(res, alert, 'Security alert resolved');
  } catch (error) {
    if (error.statusCode) return sendError(res, error.message, error.statusCode);
    logger.error(`Resolve alert error: ${error.message}`);
    next(error);
  }
};

