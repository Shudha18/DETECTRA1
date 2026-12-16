const { sendSuccess } = require('../utils/response');
const seniorReviewService = require('../services/seniorReview.service');

exports.getSeniorReviewQueue = async (req, res, next) => {
  try {
    const data = await seniorReviewService.getSeniorReviewQueue(req.user, req);
    return sendSuccess(res, data, 'Senior review queue fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getSeniorReviewContext = async (req, res, next) => {
  try {
    const data = await seniorReviewService.getSeniorReviewContext(req.params.caseId, req.user, req);
    return sendSuccess(res, data, 'Senior review context fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.approveSeniorReview = async (req, res, next) => {
  try {
    const data = await seniorReviewService.approveSeniorReview(req.params.caseId, req.user, req, req.body.comment);
    return sendSuccess(res, data, 'Investigation approved by Senior Officer review', 201);
  } catch (error) {
    next(error);
  }
};

exports.sendBackSeniorReview = async (req, res, next) => {
  try {
    const data = await seniorReviewService.sendBackSeniorReview(req.params.caseId, req.user, req, req.body.comment);
    return sendSuccess(res, data, 'Investigation sent back for correction', 201);
  } catch (error) {
    next(error);
  }
};

exports.rejectSeniorReview = async (req, res, next) => {
  try {
    const data = await seniorReviewService.rejectSeniorReview(req.params.caseId, req.user, req, req.body.reason);
    return sendSuccess(res, data, 'Investigation submission rejected', 201);
  } catch (error) {
    next(error);
  }
};