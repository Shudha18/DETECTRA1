const emergencyService = require('../services/emergency.service');
const { sendSuccess, sendError } = require('../utils/response');

/* ------------------------------- triggers -------------------------------- */

exports.triggerEvent = async (req, res, next) => {
  try {
    const data = await emergencyService.triggerEvent(req.body, req.user, req);
    return sendSuccess(res, data, 'Emergency event raised successfully', 201);
  } catch (error) {
    next(error);
  }
};

exports.listMyEvents = async (req, res, next) => {
  try {
    const data = await emergencyService.listMyEvents(
      req.user,
      { page: req.query.page, limit: req.query.limit },
      req
    );
    return sendSuccess(res, data, 'Your emergency reports fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.listEvents = async (req, res, next) => {
  try {
    const data = await emergencyService.listEvents(
      { status: req.query.status, type: req.query.type },
      { page: req.query.page, limit: req.query.limit },
      req.user,
      req
    );
    return sendSuccess(res, data, 'Emergency events fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getEvent = async (req, res, next) => {
  try {
    const data = await emergencyService.getEvent(req.params.eventId, req.user, req);
    return sendSuccess(res, data, 'Emergency event fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.evaluateTimers = async (req, res, next) => {
  try {
    const data = await emergencyService.evaluateTimers(req.user, req);
    return sendSuccess(res, data, 'Emergency evaluation completed successfully');
  } catch (error) {
    next(error);
  }
};

exports.linkCase = async (req, res, next) => {
  try {
    const data = await emergencyService.linkCase(req.params.eventId, req.body.caseId, req.user, req);
    return sendSuccess(res, data, 'Investigation case linked successfully');
  } catch (error) {
    next(error);
  }
};

exports.patterns = async (req, res, next) => {
  try {
    const data = await emergencyService.patterns(
      { type: req.query.type, status: req.query.status, days: req.query.days },
      req.user,
      req
    );
    return sendSuccess(res, data, 'Emergency patterns fetched successfully');
  } catch (error) {
    next(error);
  }
};

/* ---------------------------- lifecycle -------------------------------- */

exports.acknowledgeEvent = async (req, res, next) => {
  try {
    const data = await emergencyService.acknowledgeEvent(req.params.eventId, req.user, req);
    return sendSuccess(res, data, 'Emergency acknowledged successfully');
  } catch (error) {
    next(error);
  }
};

exports.respondEvent = async (req, res, next) => {
  try {
    const data = await emergencyService.respondEvent(req.params.eventId, req.user, req);
    return sendSuccess(res, data, 'Emergency response started successfully');
  } catch (error) {
    next(error);
  }
};

exports.assignResponder = async (req, res, next) => {
  try {
    const data = await emergencyService.assignResponder(req.params.eventId, req.body.responderId, req.user, req);
    return sendSuccess(res, data, 'Responder assigned successfully');
  } catch (error) {
    next(error);
  }
};

exports.escalateEvent = async (req, res, next) => {
  try {
    const data = await emergencyService.escalateEvent(req.params.eventId, req.body.reason, req.user, req);
    return sendSuccess(res, data, 'Emergency escalated successfully');
  } catch (error) {
    next(error);
  }
};

exports.markSafe = async (req, res, next) => {
  try {
    const data = await emergencyService.markSafe(req.params.eventId, req.user, req);
    return sendSuccess(res, data, 'Emergency marked safe');
  } catch (error) {
    next(error);
  }
};

exports.resolveEvent = async (req, res, next) => {
  try {
    const data = await emergencyService.resolveEvent(req.params.eventId, req.user, req);
    return sendSuccess(res, data, 'Emergency resolved successfully');
  } catch (error) {
    next(error);
  }
};

exports.cancelEvent = async (req, res, next) => {
  try {
    const data = await emergencyService.cancelEvent(req.params.eventId, req.body.reason, req.user, req);
    return sendSuccess(res, data, 'Emergency cancelled');
  } catch (error) {
    next(error);
  }
};

/* ------------------------------ location -------------------------------- */

exports.shareLocation = async (req, res, next) => {
  try {
    const data = await emergencyService.shareLocation(req.params.eventId, req.body, req.user, req);
    return sendSuccess(res, data, 'Location shared successfully');
  } catch (error) {
    next(error);
  }
};

exports.stopLocationShare = async (req, res, next) => {
  try {
    const data = await emergencyService.stopLocationShare(req.params.eventId, req.user, req);
    return sendSuccess(res, data, 'Location sharing stopped');
  } catch (error) {
    next(error);
  }
};

/* ----------------------------- are you safe ------------------------------ */

exports.areYouSafe = async (req, res, next) => {
  try {
    const data = await emergencyService.areYouSafe(req.params.eventId, req.body.response, req.user, req);
    return sendSuccess(res, data, 'Safety check response recorded');
  } catch (error) {
    next(error);
  }
};

/* ------------------------------- AI ------------------------------------- */

exports.generateAdvisory = async (req, res, next) => {
  try {
    const data = await emergencyService.generateAdvisory(req.params.eventId, req.user, req);
    return sendSuccess(res, data, 'Emergency analysis completed');
  } catch (error) {
    next(error);
  }
};

exports.priorityOverride = async (req, res, next) => {
  try {
    const data = await emergencyService.applyPriorityOverride(req.params.eventId, req.body, req.user, req);
    return sendSuccess(res, data, 'Priority override applied');
  } catch (error) {
    next(error);
  }
};

/* ------------------------------ evidence -------------------------------- */

exports.addEvidence = async (req, res, next) => {
  try {
    if (!req.file) {
      return sendError(res, 'A file is required to register evidence.', 400);
    }
    const data = await emergencyService.addEvidence(req.params.eventId, req.user, req, req.body, req.file);
    return sendSuccess(res, data, 'Evidence registered for emergency', 201);
  } catch (error) {
    next(error);
  }
};

exports.listEvidence = async (req, res, next) => {
  try {
    const data = await emergencyService.listEvidence(req.params.eventId, req.user, req);
    return sendSuccess(res, data, 'Evidence list fetched successfully');
  } catch (error) {
    next(error);
  }
};

/* ----------------------------- emergency contacts ----------------------- */

exports.listContacts = async (req, res, next) => {
  try {
    const data = await emergencyService.listContacts(req.user, req);
    return sendSuccess(res, data, 'Emergency contacts fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.createContact = async (req, res, next) => {
  try {
    const data = await emergencyService.createContact(req.body, req.user, req);
    return sendSuccess(res, data, 'Emergency contact saved', 201);
  } catch (error) {
    next(error);
  }
};

exports.updateContact = async (req, res, next) => {
  try {
    const data = await emergencyService.updateContact(req.params.contactId, req.body, req.user, req);
    return sendSuccess(res, data, 'Emergency contact updated');
  } catch (error) {
    next(error);
  }
};

exports.removeContact = async (req, res, next) => {
  try {
    const data = await emergencyService.removeContact(req.params.contactId, req.user, req);
    return sendSuccess(res, data, 'Emergency contact removed');
  } catch (error) {
    next(error);
  }
};

/* ------------------------------ journeys -------------------------------- */

exports.journeyOptions = async (req, res, next) => {
  try {
    return sendSuccess(res, emergencyService.journeyOptions(), 'Journey options loaded');
  } catch (error) {
    next(error);
  }
};

exports.startJourney = async (req, res, next) => {
  try {
    const data = await emergencyService.startJourney(req.body, req.user, req);
    return sendSuccess(res, data, 'Safe journey started', 201);
  } catch (error) {
    next(error);
  }
};

exports.listJourneys = async (req, res, next) => {
  try {
    const data = await emergencyService.listJourneys(
      { page: req.query.page, limit: req.query.limit },
      req.user,
      req
    );
    return sendSuccess(res, data, 'Safe journeys fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.checkInJourney = async (req, res, next) => {
  try {
    const data = await emergencyService.checkInJourney(req.params.journeyId, req.body, req.user, req);
    return sendSuccess(res, data, 'Safe journey check-in recorded');
  } catch (error) {
    next(error);
  }
};

exports.completeJourney = async (req, res, next) => {
  try {
    const data = await emergencyService.completeJourney(req.params.journeyId, req.body || {}, req.user, req);
    return sendSuccess(res, data, 'Safe journey completed');
  } catch (error) {
    next(error);
  }
};

exports.abortJourney = async (req, res, next) => {
  try {
    const data = await emergencyService.abortJourney(req.params.journeyId, req.body.reason, req.user, req);
    return sendSuccess(res, data, 'Safe journey aborted');
  } catch (error) {
    next(error);
  }
};

exports.reportUnsafe = async (req, res, next) => {
  try {
    const data = await emergencyService.reportUnsafe(req.params.journeyId, req.body, req.user, req);
    return sendSuccess(res, data, 'Unsafe journey reported. Responders can see this in the emergency feed.');
  } catch (error) {
    next(error);
  }
};

// "I'm still travelling." A check-in that also re-bases the expected arrival
// when she is running late. The message is deliberately plain: she told us she
// is fine, and the system believes her without announcing a conclusion.
exports.stillTravelling = async (req, res, next) => {
  try {
    const data = await emergencyService.stillTravelling(req.params.journeyId, req.body, req.user, req);
    return sendSuccess(res, data, 'Noted. Your expected arrival time has been updated.');
  } catch (error) {
    next(error);
  }
};

// The operational dashboard, as counts. Aggregates only: no identities, no
// locations. The responder role is enforced in the service, not by the router.
exports.responderDashboard = async (req, res, next) => {
  try {
    const data = await emergencyService.responderDashboard(req.user, req);
    return sendSuccess(res, data, 'Safety responder dashboard counts fetched.');
  } catch (error) {
    next(error);
  }
};

// Responder-facing overdue queue. "Attention required" is the only claim made
// here, and the payload says so explicitly so a client cannot present it as an
// emergency feed.
exports.overdueAttention = async (req, res, next) => {
  try {
    const data = await emergencyService.overdueAttention(
      { page: req.query.page, limit: req.query.limit },
      req.user,
      req
    );
    return sendSuccess(res, data, 'Overdue journeys fetched. Attention only — not emergencies.');
  } catch (error) {
    next(error);
  }
};

exports.acknowledgeAttention = async (req, res, next) => {
  try {
    const data = await emergencyService.acknowledgeAttention(req.params.journeyId, req.user, req);
    return sendSuccess(res, data, 'Overdue journey acknowledged.');
  } catch (error) {
    next(error);
  }
};

exports.escalateAttention = async (req, res, next) => {
  try {
    const data = await emergencyService.escalateAttention(req.params.journeyId, req.body, req.user, req);
    return sendSuccess(res, data, 'Attention raised on this journey. No emergency was created and no one was contacted.');
  } catch (error) {
    next(error);
  }
};