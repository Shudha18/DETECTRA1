const express = require('express');
const router = express.Router();
const emergencyController = require('../controllers/emergency.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validator');
const { journeyStartSchema, journeyParamSchema, journeyCheckInSchema, journeyAbortSchema, journeyUnsafeSchema, journeyStillTravellingSchema, journeyAttentionEscalateSchema, journeyCompleteSchema } = require('../utils/validators');

router.get('/options', authenticate, emergencyController.journeyOptions);
router.post('/', authenticate, validate(journeyStartSchema), emergencyController.startJourney);
router.get('/', authenticate, emergencyController.listJourneys);
router.post('/:journeyId/check-in', authenticate, validate(journeyCheckInSchema), emergencyController.checkInJourney);
// "I'm still travelling" — offered when a journey runs past its expected
// arrival, so she can confirm she is fine and re-base the expected arrival
// without having to say she feels unsafe.
router.post('/:journeyId/still-travelling', authenticate, validate(journeyStillTravellingSchema), emergencyController.stillTravelling);
router.post('/:journeyId/unsafe', authenticate, validate(journeyUnsafeSchema), emergencyController.reportUnsafe);
// The optional final position travels with the same rules as any other check-in.
router.post('/:journeyId/complete', authenticate, validate([...journeyParamSchema, ...journeyCompleteSchema]), emergencyController.completeJourney);
router.post('/:journeyId/abort', authenticate, validate(journeyAbortSchema), emergencyController.abortJourney);

module.exports = router;