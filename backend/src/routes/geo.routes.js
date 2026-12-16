const express = require('express');
const router = express.Router();
const geocodingController = require('../controllers/geocoding.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validator');
const { reverseGeocodeQuerySchema } = require('../utils/validators');

/**
 * Address lookup for the personal-safety surface.
 *
 * Authenticated, but not role-restricted: any signed-in user looking up the
 * address of a coordinate they hold is not privileged. It reads nothing from
 * the database and returns no other user's data, so it cannot become an IDOR
 * surface. The endpoint is deliberately NOT under the internal platform block
 * so a WOMEN_USER can use it.
 */
router.get(
  '/reverse',
  authenticate,
  validate(reverseGeocodeQuerySchema),
  geocodingController.reverseGeocode
);

module.exports = router;
