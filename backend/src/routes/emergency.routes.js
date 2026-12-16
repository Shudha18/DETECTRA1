const express = require('express');
const router = express.Router();
const emergencyController = require('../controllers/emergency.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validator');
const { upload } = require('../middleware/fileUpload');
const { denyWomenUser } = require('../middleware/rbac');
const {
  emergencyTriggerSchema,
  emergencyEventParamSchema,
  emergencyLocationShareSchema,
  emergencyPriorityOverrideSchema,
  emergencyResponderSchema,
  emergencyAreYouSafeSchema,
  emergencyCancelSchema,
  emergencyReasonBodySchema,
  emergencyEvidenceSchema,
  emergencyLinkCaseSchema,
  journeyParamSchema,
  journeyAttentionEscalateSchema,
} = require('../utils/validators');

/**
 * This router mixes two audiences, and the two must never blur.
 *
 *   PERSONAL  — her own SOS and her own event: trigger, getEvent, mark-safe,
 *               are-you-safe, cancel, share-location, stop-location, advisory,
 *               link-case. Owner-scoped in the service layer and reachable by
 *               WOMEN_USER.
 *
 *   RESPONDER — the operational queue that other people's emergencies live in:
 *               list, evaluate, patterns, responder dashboard, overdue
 *               attention queue, acknowledge, respond, assign, escalate,
 *               resolve, priority, evidence. Refused for a survivor.
 *
 * Before this split every route on this file ran on `authenticate` alone. The
 * service layer did keep a woman inside her own records, but the responder
 * routes had no route-level refusal at all, so the boundary depended entirely
 * on one service file staying correct. It is now stated per route here too, so
 * a survivor is refused even if a service check were ever relaxed.
 */
const respondersOnly = denyWomenUser('emergency-responder-operations');

// A woman's OWN emergency reports: her history, and the "you already have an
// open SOS" check on the SOS screen. Registered before `/:eventId` so the literal
// path is not swallowed by the event parameter, and deliberately NOT behind
// respondersOnly — the responder feed stays closed to her.
router.get('/mine', authenticate, emergencyController.listMyEvents);

router.get('/', authenticate, respondersOnly, emergencyController.listEvents);
router.post('/trigger', authenticate, validate(emergencyTriggerSchema), emergencyController.triggerEvent);
router.get('/evaluate', authenticate, respondersOnly, emergencyController.evaluateTimers);
router.get('/patterns', authenticate, respondersOnly, emergencyController.patterns);

// Overdue attention queue. Positioned before `/:eventId` so the literal path
// cannot be swallowed by the event parameter.
//
// ATTENTION ONLY. A late journey is not an emergency: these routes create no
// emergency event, no case, and no contact with anyone, and the payload says so
// so it cannot be mistaken for the emergency feed.
router.get('/attention/overdue', authenticate, respondersOnly, emergencyController.overdueAttention);

// Operational dashboard counts. Also a literal path placed before `/:eventId`,
// for the same reason.
router.get('/responder/dashboard', authenticate, respondersOnly, emergencyController.responderDashboard);
router.post('/attention/:journeyId/acknowledge', authenticate, respondersOnly, validate(journeyParamSchema), emergencyController.acknowledgeAttention);
router.post('/attention/:journeyId/escalate', authenticate, respondersOnly, validate(journeyAttentionEscalateSchema), emergencyController.escalateAttention);

router.get('/:eventId', authenticate, validate(emergencyEventParamSchema), emergencyController.getEvent);

router.post('/:eventId/acknowledge', authenticate, respondersOnly, validate(emergencyEventParamSchema), emergencyController.acknowledgeEvent);
router.post('/:eventId/respond', authenticate, respondersOnly, validate(emergencyEventParamSchema), emergencyController.respondEvent);
router.post('/:eventId/assign', authenticate, respondersOnly, validate(emergencyResponderSchema), emergencyController.assignResponder);
router.post('/:eventId/escalate', authenticate, respondersOnly, validate(emergencyReasonBodySchema), emergencyController.escalateEvent);
router.post('/:eventId/mark-safe', authenticate, validate(emergencyEventParamSchema), emergencyController.markSafe);
router.post('/:eventId/resolve', authenticate, respondersOnly, validate(emergencyEventParamSchema), emergencyController.resolveEvent);
router.post('/:eventId/cancel', authenticate, validate(emergencyCancelSchema), emergencyController.cancelEvent);

router.post('/:eventId/share-location', authenticate, validate(emergencyLocationShareSchema), emergencyController.shareLocation);
router.post('/:eventId/stop-location', authenticate, validate(emergencyEventParamSchema), emergencyController.stopLocationShare);

router.post('/:eventId/are-you-safe', authenticate, validate(emergencyAreYouSafeSchema), emergencyController.areYouSafe);

router.post('/:eventId/advisory', authenticate, validate(emergencyEventParamSchema), emergencyController.generateAdvisory);
router.post('/:eventId/priority', authenticate, respondersOnly, validate(emergencyPriorityOverrideSchema), emergencyController.priorityOverride);

router.post('/:eventId/evidence', authenticate, respondersOnly, upload.single('file'), validate(emergencyEvidenceSchema), emergencyController.addEvidence);
router.get('/:eventId/evidence', authenticate, respondersOnly, validate(emergencyEventParamSchema), emergencyController.listEvidence);

router.post('/:eventId/link-case', authenticate, respondersOnly, validate(emergencyLinkCaseSchema), emergencyController.linkCase);

module.exports = router;