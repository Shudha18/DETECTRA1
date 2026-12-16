const { sendSuccess } = require('../utils/response');
const caseService = require('../services/case.service');

exports.createCase = async (req, res, next) => {
  try {
    const data = await caseService.createCase(req.body, req.user, req);
    return sendSuccess(res, data, 'Case created successfully', 201);
  } catch (error) {
    next(error);
  }
};

exports.getCases = async (req, res, next) => {
  try {
    const data = await caseService.getCases(req.query, { page: req.query.page, limit: req.query.limit }, req.user, req);
    return sendSuccess(res, data, 'Cases fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getCaseStats = async (req, res, next) => {
  try {
    const data = await caseService.getCaseStats(req.user);
    return sendSuccess(res, data, 'Case statistics fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getCaseById = async (req, res, next) => {
  try {
    const data = await caseService.getCaseById(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Case fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.updateCase = async (req, res, next) => {
  try {
    const data = await caseService.updateCase(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Case updated successfully');
  } catch (error) {
    next(error);
  }
};

exports.assignCase = async (req, res, next) => {
  try {
    const data = await caseService.assignOfficers(req.params.id, req.body.assignments, req.user, req);
    return sendSuccess(res, data, 'Case assigned successfully');
  } catch (error) {
    next(error);
  }
};

exports.getCaseTeam = async (req, res, next) => {
  try {
    const data = await caseService.getCaseTeam(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Case team fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.addInvestigator = async (req, res, next) => {
  try {
    const data = await caseService.addInvestigator(req.params.id, req.body.userId, req.user, req);
    return sendSuccess(res, data, 'Investigator added successfully');
  } catch (error) {
    next(error);
  }
};

exports.removeInvestigator = async (req, res, next) => {
  try {
    const data = await caseService.removeInvestigator(req.params.id, req.params.userId, req.user, req);
    return sendSuccess(res, data, 'Investigator removed successfully');
  } catch (error) {
    next(error);
  }
};

exports.addCaseNote = async (req, res, next) => {
  try {
    const data = await caseService.addNote(req.params.id, req.body.text, req.user, req);
    return sendSuccess(res, data, 'Case note added successfully');
  } catch (error) {
    next(error);
  }
};

exports.getCaseTimeline = async (req, res, next) => {
  try {
    const data = await caseService.getCaseTimeline(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Case timeline fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getCaseNotes = async (req, res, next) => {
  try {
    const data = await caseService.getCaseNotes(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Case notes fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getCaseActivity = async (req, res, next) => {
  try {
    const data = await caseService.getCaseById(req.params.id, req.user, req, { auditView: false });
    return sendSuccess(res, data.recentActivity || [], 'Case activity fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.closeCase = async (req, res, next) => {
  try {
    const data = await caseService.closeCase(req.params.id, req.user, req, {
      closureReason: req.body.closureReason,
      closingSummary: req.body.closingSummary,
    });
    return sendSuccess(res, data, 'Case closed successfully');
  } catch (error) {
    next(error);
  }
};

exports.archiveCase = async (req, res, next) => {
  try {
    const data = await caseService.archiveCase(req.params.id, req.user, req, req.body.reason);
    return sendSuccess(res, data, 'Case archived successfully');
  } catch (error) {
    next(error);
  }
};

exports.reopenCase = async (req, res, next) => {
  try {
    const data = await caseService.reopenCase(req.params.id, req.user, req, req.body.reason);
    return sendSuccess(res, data, 'Case reopened successfully');
  } catch (error) {
    next(error);
  }
};

exports.deleteCase = async (req, res, next) => {
  try {
    const data = await caseService.softDelete(req.params.id, req.user, req, req.body.reason);
    return sendSuccess(res, data, 'Case deleted successfully');
  } catch (error) {
    next(error);
  }
};

exports.placeLegalHold = async (req, res, next) => {
  try {
    const data = await caseService.placeLegalHold(req.params.id, req.user, req.body.reason, req);
    return sendSuccess(res, data, 'Legal hold placed');
  } catch (error) {
    next(error);
  }
};

exports.removeLegalHold = async (req, res, next) => {
  try {
    const data = await caseService.removeLegalHold(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Legal hold removed');
  } catch (error) {
    next(error);
  }
};

exports.upsertInvestigationReport = async (req, res, next) => {
  try {
    const data = await caseService.upsertInvestigationReport(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Investigation report saved');
  } catch (error) {
    next(error);
  }
};

exports.submitInvestigation = async (req, res, next) => {
  try {
    const data = await caseService.submitInvestigation(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Investigation submitted for review');
  } catch (error) {
    next(error);
  }
};