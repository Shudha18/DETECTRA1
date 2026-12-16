const { sendSuccess } = require('../utils/response');
const forensicService = require('../services/forensic.service');

exports.listForensicRequests = async (req, res, next) => {
  try {
    const data = await forensicService.listForensicRequests(
      { caseId: req.query.caseId, status: req.query.status },
      { page: req.query.page, limit: req.query.limit },
      req.user,
      req
    );
    return sendSuccess(res, data, 'Forensic requests fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.createForensicRequest = async (req, res, next) => {
  try {
    const data = await forensicService.createForensicRequest(req.params.caseId, req.body, req.user, req);
    return sendSuccess(res, data, 'Forensic review requested', 201);
  } catch (error) {
    next(error);
  }
};

exports.getForensicRequest = async (req, res, next) => {
  try {
    const data = await forensicService.getForensicRequest(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Forensic request fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.assignForensicRequest = async (req, res, next) => {
  try {
    const data = await forensicService.assignForensicRequest(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Forensic request assigned');
  } catch (error) {
    next(error);
  }
};

exports.acceptForensicRequest = async (req, res, next) => {
  try {
    const data = await forensicService.acceptForensicRequest(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Forensic request accepted');
  } catch (error) {
    next(error);
  }
};

exports.startForensicExamination = async (req, res, next) => {
  try {
    const data = await forensicService.startForensicExamination(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Forensic examination started');
  } catch (error) {
    next(error);
  }
};

exports.recordForensicFindings = async (req, res, next) => {
  try {
    const data = await forensicService.recordForensicFindings(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Forensic findings recorded');
  } catch (error) {
    next(error);
  }
};

exports.completeForensicReview = async (req, res, next) => {
  try {
    const data = await forensicService.completeForensicReview(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Forensic review completed');
  } catch (error) {
    next(error);
  }
};