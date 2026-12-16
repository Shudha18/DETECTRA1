const auditService = require('../services/audit.service');
const { sendSuccess } = require('../utils/response');
const logger = require('../utils/logger');

exports.getLogs = async (req, res, next) => {
  try {
    const {
      action,
      eventType,
      eventCategory,
      severity,
      result,
      role,
      actorRole,
      actorId,
      performedBy,
      requestId,
      resourceType,
      resourceId,
      caseId,
      documentId,
      evidenceId,
      workflowId,
      dateFrom,
      dateTo,
      startDate,
      endDate,
      search,
      sortBy,
      sortOrder,
      page,
      limit,
    } = req.query;

    const data = await auditService.getLogs(
      {
        action,
        eventType,
        eventCategory,
        severity,
        result,
        role,
        actorRole,
        actorId,
        performedBy,
        requestId,
        resourceType,
        resourceId,
        caseId,
        documentId,
        evidenceId,
        workflowId,
        dateFrom,
        dateTo,
        startDate,
        endDate,
        search,
        sortBy,
        sortOrder,
      },
      { page, limit }
    );
    return sendSuccess(res, data, 'Audit logs retrieved');
  } catch (error) {
    logger.error(`Get audit logs error: ${error.message}`);
    next(error);
  }
};

exports.exportLogs = async (req, res, next) => {
  try {
    const result = await auditService.getLogs({}, { page: 1, limit: 500 });
    return sendSuccess(res, result.logs, 'Audit logs exported');
  } catch (error) {
    logger.error(`Export audit logs error: ${error.message}`);
    next(error);
  }
};

exports.getStats = async (req, res, next) => {
  try {
    const { windowSeconds, from } = req.query;
    const data = await auditService.getSecurityStats({ windowSeconds, from });
    return sendSuccess(res, data, 'Security statistics retrieved');
  } catch (error) {
    logger.error(`Get audit stats error: ${error.message}`);
    next(error);
  }
};

exports.getIntegrity = async (req, res, next) => {
  try {
    const result = await auditService.verifyIntegrity({});
    return sendSuccess(res, result, result.valid ? 'Audit chain integrity verified' : 'Audit chain integrity check FAILED');
  } catch (error) {
    logger.error(`Audit integrity check error: ${error.message}`);
    next(error);
  }
};