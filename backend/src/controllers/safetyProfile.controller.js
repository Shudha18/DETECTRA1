const safetyProfileService = require('../services/safetyProfile.service');
const { sendSuccess } = require('../utils/response');

/**
 * Women Safety first-time registration / profile controller.
 *
 * Thin pass-through, exactly like emergency.controller: no auth logic lives
 * here. Every handler forwards `req.user` (derived from the verified token by
 * the authenticate middleware) to the service, which owns all authorization.
 */

exports.getMyProfile = async (req, res, next) => {
  try {
    const data = await safetyProfileService.getMyProfile(req.user, req);
    return sendSuccess(res, data, 'Safety profile fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.updateMyProfile = async (req, res, next) => {
  try {
    const data = await safetyProfileService.updateMyProfile(req.body, req.user, req);
    return sendSuccess(res, data, 'Safety profile updated successfully');
  } catch (error) {
    next(error);
  }
};

exports.getOnboarding = async (req, res, next) => {
  try {
    const data = await safetyProfileService.getOnboardingStatus(req.user);
    return sendSuccess(res, data, 'Onboarding status fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.completeStep = async (req, res, next) => {
  try {
    const data = await safetyProfileService.completeStep(req.body.step, req.body, req.user, req);
    return sendSuccess(res, data, 'Step completed successfully');
  } catch (error) {
    next(error);
  }
};

exports.getPhoneVerificationSupport = async (req, res, next) => {
  try {
    const data = safetyProfileService.getPhoneVerificationSupport();
    return sendSuccess(res, data, 'Mobile verification support fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.startPhoneVerification = async (req, res, next) => {
  try {
    const data = await safetyProfileService.startPhoneVerification(req.user, req);
    return sendSuccess(res, data, 'Verification started successfully');
  } catch (error) {
    next(error);
  }
};

exports.confirmPhoneVerification = async (req, res, next) => {
  try {
    const data = await safetyProfileService.confirmPhoneVerification(req.body, req.user, req);
    return sendSuccess(res, data, 'Mobile number verified successfully');
  } catch (error) {
    next(error);
  }
};

exports.getSafetyStatus = async (req, res, next) => {
  try {
    const data = await safetyProfileService.getSafetyStatus(req.user, req);
    return sendSuccess(res, data, 'Safety status fetched successfully');
  } catch (error) {
    next(error);
  }
};

// The official police/emergency number and Women Safety Officer contact, as
// configured by an operator. Returns an honest "not configured" state rather
// than a default number.
exports.getOfficialContacts = async (req, res, next) => {
  try {
    const data = safetyProfileService.getOfficialContacts(req.user);
    return sendSuccess(res, data, 'Official safety contacts fetched successfully');
  } catch (error) {
    next(error);
  }
};

// Her own movement, during a journey and only then. No userId is accepted.
exports.getMyMovement = async (req, res, next) => {
  try {
    const data = await safetyProfileService.getMyMovement(req.user, req);
    return sendSuccess(res, data, 'Your movement fetched successfully');
  } catch (error) {
    next(error);
  }
};
