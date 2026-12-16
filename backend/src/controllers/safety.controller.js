const emergencyService = require('../services/emergency.service');
const { sendSuccess } = require('../utils/response');

// Legacy /safety/* endpoints delegate to the Module 9 Emergency service so the
// project keeps a single implementation of the safety domain.
exports.sendSOS = async (req, res, next) => {
  try {
    const data = await emergencyService.triggerEvent({ ...req.body, type: 'SOS' }, req.user, req);
    return sendSuccess(res, data, 'SOS raised successfully', 201);
  } catch (error) {
    next(error);
  }
};

exports.trackJourney = async (req, res, next) => {
  try {
    const data = await emergencyService.startJourney(req.body, req.user, req);
    return sendSuccess(res, data, 'Safe journey tracking started', 201);
  } catch (error) {
    next(error);
  }
};

exports.getStatus = async (req, res, next) => {
  try {
    const data = await emergencyService.listEvents({}, req.query, req.user, req);
    return sendSuccess(res, data, 'Safety status fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.respondToAlert = async (req, res, next) => {
  try {
    const { eventId, action, responderId, reason } = req.body;
    if (!eventId) throw Object.assign(new Error('eventId is required'), { statusCode: 400 });
    let data;
    if (action === 'assign') {
      data = await emergencyService.assignResponder(eventId, responderId, req.user, req);
    } else if (action === 'escalate') {
      data = await emergencyService.escalateEvent(eventId, reason, req.user, req);
    } else {
      data = await emergencyService.acknowledgeEvent(eventId, req.user, req);
    }
    return sendSuccess(res, data, 'Emergency response recorded');
  } catch (error) {
    next(error);
  }
};