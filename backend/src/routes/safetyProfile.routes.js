const express = require('express');
const router = express.Router();
const safetyProfileController = require('../controllers/safetyProfile.controller');
const { authenticate } = require('../middleware/auth');
const { requireRole, ROLES } = require('../middleware/rbac');
const { validate } = require('../middleware/validator');
const {
  safetyProfileUpdateSchema,
  onboardingStepSchema,
  phoneVerificationConfirmSchema,
} = require('../utils/validators');

/**
 * Women Safety first-time registration and private profile.
 *
 * Every route is:
 *   authenticate            -> derive the acting user from the verified token
 *   requireRole(WOMEN_USER) -> owner-only surface
 *
 * There is deliberately NO route that accepts a userId. A woman can only ever
 * read or write HER OWN profile, and another woman, a safety responder, an
 * auditor and SUPER_ADMIN are all refused: the home address, mobile number and
 * emergency contacts of a survivor are never exposed to unrelated roles.
 *
 * The existing WOMEN_USER role is reused unchanged. No new role is introduced.
 */

const womenOnly = requireRole(ROLES.WOMEN_USER);

router.get('/', authenticate, womenOnly, safetyProfileController.getMyProfile);
router.put('/', authenticate, womenOnly, validate(safetyProfileUpdateSchema), safetyProfileController.updateMyProfile);

router.get('/onboarding', authenticate, womenOnly, safetyProfileController.getOnboarding);
router.post('/onboarding/step', authenticate, womenOnly, validate(onboardingStepSchema), safetyProfileController.completeStep);

router.get(
  '/phone-verification',
  authenticate,
  womenOnly,
  safetyProfileController.getPhoneVerificationSupport
);
router.post(
  '/phone-verification/start',
  authenticate,
  womenOnly,
  safetyProfileController.startPhoneVerification
);
router.post(
  '/phone-verification/confirm',
  authenticate,
  womenOnly,
  validate(phoneVerificationConfirmSchema),
  safetyProfileController.confirmPhoneVerification
);

// Single derived headline status for the Women Safety home screen. A
// presentation mapping over existing SafeJourney / EmergencyEvent states.
router.get('/safety-status', authenticate, womenOnly, safetyProfileController.getSafetyStatus);

// Official external contacts, as an operator configured them. Reports
// "not configured" honestly; never returns a default, a guessed or a hardcoded
// emergency number, and never returns a responder user or responder phone
// number.
router.get('/official-contacts', authenticate, womenOnly, safetyProfileController.getOfficialContacts);

// Her own movement. Scoped to the authenticated user, single subject, and only
// populated while a journey is active. There is deliberately no route that
// takes a userId, so another woman's movement cannot be requested.
router.get('/my-movement', authenticate, womenOnly, safetyProfileController.getMyMovement);

module.exports = router;
