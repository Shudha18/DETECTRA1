const safetyEscalationService = require('../services/safetyEscalation.service');
const { sendSuccess } = require('../utils/response');

exports.create = async (req, res, next) => {
  try {
    const data = await safetyEscalationService.create(req.body, req.user, req);
    return sendSuccess(
      res,
      data,
      'Safety escalation recorded for follow-up. No police, court or legal system has been contacted and no notification has been sent.',
      201
    );
  } catch (error) {
    next(error);
  }
};

exports.list = async (req, res, next) => {
  try {
    const data = await safetyEscalationService.list(
      { target: req.query.target, status: req.query.status },
      { page: req.query.page, limit: req.query.limit },
      req.user,
      req
    );
    return sendSuccess(res, data, 'Safety escalations fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getOne = async (req, res, next) => {
  try {
    const data = await safetyEscalationService.getOne(req.params.escalationId, req.user, req);
    return sendSuccess(res, data, 'Safety escalation fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.resolve = async (req, res, next) => {
  try {
    const data = await safetyEscalationService.resolve(req.params.escalationId, req.body, req.user, req);
    return sendSuccess(res, data, 'Safety escalation completed');
  } catch (error) {
    next(error);
  }
};

// Opening an investigation from an escalation. Deliberately NOT the responder
// route: the service requires CASES_CREATE, so the router's role check is a
// first gate and the permission is the real one.
exports.createCase = async (req, res, next) => {
  try {
    // Built field by field rather than passed as `req.body`. Validation rejects
    // bad values but does not strip unknown ones, so forwarding the body would
    // hand the service whatever else the client sent — a name, a phone number, a
    // latitude — for it to decline to use. An allowlist makes "the safety record
    // is never copied" a property of the call instead of a promise about the
    // service's discipline.
    const allowed = {
      title: req.body && req.body.title,
      description: req.body && req.body.description,
      type: req.body && req.body.type,
      priority: req.body && req.body.priority,
    };
    const data = await safetyEscalationService.createCaseFromEscalation(
      req.params.escalationId,
      allowed,
      req.user,
      req
    );
    return sendSuccess(
      res,
      data,
      'Investigation case created and linked. The safety record was referenced, not copied.'
    );
  } catch (error) {
    next(error);
  }
};

// Ask the existing legal review workflow to assess the linked case. Creates no
// case, no review round and no conclusion of its own.
exports.requestLegalReview = async (req, res, next) => {
  try {
    const data = await safetyEscalationService.requestLegalReviewForEscalation(
      req.params.escalationId,
      req.body,
      req.user,
      req
    );
    return sendSuccess(
      res,
      data,
      'Legal review requested on the linked case. No legal conclusion has been recorded; the Legal Officer makes the assessment.'
    );
  } catch (error) {
    next(error);
  }
};

exports.cancel = async (req, res, next) => {
  try {
    const data = await safetyEscalationService.cancel(req.params.escalationId, req.body && req.body.note, req.user, req);
    return sendSuccess(res, data, 'Safety escalation cancelled');
  } catch (error) {
    next(error);
  }
};