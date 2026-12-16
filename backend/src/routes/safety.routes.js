const express = require('express');
const router = express.Router();
const safetyController = require('../controllers/safety.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validator');
const { requireRole, denyWomenUser } = require('../middleware/rbac');
const { ROLES } = require('../utils/constants');
const { emergencyTriggerSchema, journeyStartSchema } = require('../utils/validators');

// Legacy /safety/* aliases reuse the SAME request-body schemas as /emergency/*
// and /safe-journeys/*. They must never become an unvalidated side entrance,
// so every mutating legacy route goes through the same HTTP validation layer.

// Personal: these two are her own SOS and her own journey, and both act on her
// own records only. They stay open to WOMEN_USER.
router.post('/sos', authenticate, validate(emergencyTriggerSchema), safetyController.sendSOS);
router.post('/journey', authenticate, validate(journeyStartSchema), safetyController.trackJourney);
router.get('/status', authenticate, safetyController.getStatus);

// Responder-only operational route, refused for a survivor by requireRole AND
// by the explicit women boundary, so the intent survives a future refactor that
// widens requireRole.
router.post(
  '/respond',
  authenticate,
  denyWomenUser('safety-respond'),
  requireRole(ROLES.SAFETY_RESPONDER, ROLES.SUPER_ADMIN),
  safetyController.respondToAlert
);

module.exports = router;
