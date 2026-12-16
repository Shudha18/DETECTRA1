const { sendSuccess } = require('../utils/response');
const courtReviewService = require('../services/courtReview.service');

exports.getCourtReviewQueue = async (req, res, next) => {
  try {
    const data = await courtReviewService.getCourtReviewQueue(req.user, req);
    return sendSuccess(res, data, 'Court review queue fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getCourtReviewContext = async (req, res, next) => {
  try {
    const data = await courtReviewService.getCourtReviewContext(req.params.caseId, req.user, req);
    return sendSuccess(res, data, 'Court review context fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.requestCourtReview = async (req, res, next) => {
  try {
    const data = await courtReviewService.requestCourtReview(req.params.caseId, req.user, req, req.body);
    return sendSuccess(res, data, 'Court-side review requested', 201);
  } catch (error) {
    next(error);
  }
};

exports.assignCourtReview = async (req, res, next) => {
  try {
    const data = await courtReviewService.assignCourtReview(req.params.caseId, req.user, req, req.body);
    return sendSuccess(res, data, 'Court-side review assigned to court user', 201);
  } catch (error) {
    next(error);
  }
};

exports.respondCourtReview = async (req, res, next) => {
  try {
    const data = await courtReviewService.respondCourtReview(req.params.caseId, req.user, req, req.body);
    return sendSuccess(res, data, 'Court-side response recorded', 201);
  } catch (error) {
    next(error);
  }
};

exports.completeCourtReview = async (req, res, next) => {
  try {
    const data = await courtReviewService.completeCourtReview(req.params.caseId, req.user, req);
    return sendSuccess(res, data, 'Court-side review completed', 201);
  } catch (error) {
    next(error);
  }
};