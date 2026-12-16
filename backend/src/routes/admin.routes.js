const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/rbac');
const adminController = require('../controllers/admin.controller');
const { ROLES } = require('../utils/constants');

router.get(
  '/dashboard',
  authenticate,
  requireRole(ROLES.SUPER_ADMIN),
  adminController.getDashboard
);

module.exports = router;
