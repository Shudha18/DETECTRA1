const { sendSuccess } = require('../utils/response');
const superReviewService = require('../services/superReview.service');

exports.getSuperReviewQueue = async (req, res, next) => {
  try {
    const data = await superReviewService.getSuperReviewQueue(req.user, req);
    return sendSuccess(res, data, 'Super officer review queue fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getSuperReviewContext = async (req, res, next) => {
  try {
    const data = await superReviewService.getSuperReviewContext(req.params.caseId, req.user, req);
    return sendSuccess(res, data, 'Super officer review context fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.requestSuperReview = async (req, res, next) => {
  try {
    const data = await superReviewService.requestSuperReview(req.params.caseId, req.user, req, req.body);
    return sendSuccess(res, data, 'Super officer review requested', 201);
  } catch (error) {
    next(error);
  }
};

exports.approveSuperReview = async (req, res, next) => {
  try {
    const data = await superReviewService.approveSuperReview(req.params.caseId, req.user, req, req.body.comment);
    return sendSuccess(res, data, 'Super officer review approved by Super Officer', 201);
  } catch (error) {
    next(error);
  }
};

exports.sendBackSuperReview = async (req, res, next) => {
  try {
    const data = await superReviewService.sendBackSuperReview(req.params.caseId, req.user, req, req.body.comment);
    return sendSuccess(res, data, 'Package sent back for correction by Super Officer', 201);
  } catch (error) {
    next(error);
  }
};

exports.rejectSuperReview = async (req, res, next) => {
  try {
    const data = await superReviewService.rejectSuperReview(req.params.caseId, req.user, req, req.body.reason);
    return sendSuccess(res, data, 'Package rejected by Super Officer', 201);
  } catch (error) {
    next(error);
  }
};