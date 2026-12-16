const express = require('express');
const router = express.Router();
const auditController = require('../controllers/audit.controller');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/rbac');
const { ROLES } = require('../utils/constants');
const { adminLimiter } = require('../middleware/rateLimiter');

router.use(adminLimiter);

router.get('/', authenticate, requireRole(ROLES.SUPER_ADMIN, ROLES.AUDITOR), auditController.getLogs);
router.get('/export', authenticate, requireRole(ROLES.SUPER_ADMIN, ROLES.AUDITOR), auditController.exportLogs);
router.get('/stats', authenticate, requireRole(ROLES.SUPER_ADMIN, ROLES.AUDITOR), auditController.getStats);
router.get('/integrity', authenticate, requireRole(ROLES.SUPER_ADMIN, ROLES.AUDITOR), auditController.getIntegrity);

module.exports = router;