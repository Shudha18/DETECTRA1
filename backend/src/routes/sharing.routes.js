const express = require('express');
const router = express.Router();
const sharingController = require('../controllers/sharing.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');
const { PERMISSIONS } = require('../utils/constants');

/**
 * Resource sharing is an internal collaboration feature: it grants one officer
 * access to another officer's case or document.
 *
 * These three routes previously ran on `authenticate` alone, so any signed-in
 * account could list and revoke platform-wide share grants. WOMEN_USER holds
 * none of the case/document permissions that sharing rides on, and is refused
 * outright at the router level, so a survivor can neither read nor alter a
 * share record.
 */
const canShare = requirePermission(PERMISSIONS.CASES_VIEW);

router.post('/', authenticate, canShare, sharingController.shareResource);
router.get('/', authenticate, canShare, sharingController.getResourceShares);
router.delete('/:id', authenticate, canShare, sharingController.revokeShare);

module.exports = router;
