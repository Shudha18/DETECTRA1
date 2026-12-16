const express = require('express');
const router = express.Router();
const breakglassController = require('../controllers/breakglass.controller');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/rbac');
const { ROLES } = require('../utils/constants');
const { adminLimiter } = require('../middleware/rateLimiter');

router.use(adminLimiter);

router.post('/request', authenticate, requireRole(ROLES.SUPER_ADMIN), breakglassController.requestBreakGlass);
router.get('/', authenticate, requireRole(ROLES.SUPER_ADMIN), breakglassController.listRequests);
router.post('/:requestId/decide', authenticate, requireRole(ROLES.SUPER_ADMIN), breakglassController.decide);
router.post('/:requestId/revoke', authenticate, requireRole(ROLES.SUPER_ADMIN), breakglassController.revoke);

module.exports = router;