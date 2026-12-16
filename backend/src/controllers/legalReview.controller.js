const { sendSuccess } = require('../utils/response');
const legalReviewService = require('../services/legalReview.service');

exports.getLegalReviewQueue = async (req, res, next) => {
  try {
    const data = await legalReviewService.getLegalReviewQueue(req.user, req);
    return sendSuccess(res, data, 'Legal review queue fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getLegalReviewContext = async (req, res, next) => {
  try {
    const data = await legalReviewService.getLegalReviewContext(req.params.caseId, req.user, req);
    return sendSuccess(res, data, 'Legal review context fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.requestLegalReview = async (req, res, next) => {
  try {
    const data = await legalReviewService.requestLegalReview(req.params.caseId, req.user, req, req.body);
    return sendSuccess(res, data, 'Legal review requested', 201);
  } catch (error) {
    next(error);
  }
};

exports.approveLegalReview = async (req, res, next) => {
  try {
    const data = await legalReviewService.approveLegalReview(req.params.caseId, req.user, req, req.body.comment);
    return sendSuccess(res, data, 'Legal review approved by Legal Officer', 201);
  } catch (error) {
    next(error);
  }
};

exports.sendBackLegalReview = async (req, res, next) => {
  try {
    const data = await legalReviewService.sendBackLegalReview(req.params.caseId, req.user, req, req.body.comment);
    return sendSuccess(res, data, 'Legal package sent back for correction', 201);
  } catch (error) {
    next(error);
  }
};

exports.rejectLegalReview = async (req, res, next) => {
  try {
    const data = await legalReviewService.rejectLegalReview(req.params.caseId, req.user, req, req.body.reason);
    return sendSuccess(res, data, 'Legal package rejected', 201);
  } catch (error) {
    next(error);
  }
};