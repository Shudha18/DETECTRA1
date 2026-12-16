const express = require('express');
const router = express.Router();

const authRoutes = require('./auth.routes');
const userRoutes = require('./user.routes');
const caseRoutes = require('./case.routes');
const documentRoutes = require('./document.routes');
const workflowRoutes = require('./workflow.routes');
const evidenceRoutes = require('./evidence.routes');
const auditRoutes = require('./audit.routes');
const securityRoutes = require('./security.routes');
const breakglassRoutes = require('./breakglass.routes');
const sharingRoutes = require('./sharing.routes');
const aiRoutes = require('./ai.routes');
const safetyRoutes = require('./safety.routes');
const emergencyRoutes = require('./emergency.routes');
const emergencyContactsRoutes = require('./emergencyContacts.routes');
const safeJourneysRoutes = require('./safeJourneys.routes');
const geoRoutes = require('./geo.routes');
const safetyProfileRoutes = require('./safetyProfile.routes');
const safetyEscalationsRoutes = require('./safetyEscalations.routes');
const adminRoutes = require('./admin.routes');
const forensicRoutes = require('./forensic.routes');
const seniorReviewRoutes = require('./seniorReview.routes');
const legalReviewRoutes = require('./legalReview.routes');
const superReviewRoutes = require('./superReview.routes');
const courtReviewRoutes = require('./courtReview.routes');
const { denyWomenUser } = require('../middleware/rbac');
const { authenticate } = require('../middleware/auth');

/**
 * The internal DETECTRA investigation platform.
 *
 * These modules belong to employees and are not part of the personal safety
 * service. A WOMEN_USER is refused on the SERVER here, before any controller
 * runs, for every route on the router — including routes that have no
 * permission guard of their own (workflow, sharing, and most of ai did not) and
 * including any route added to these routers in future.
 *
 * The Women Safety surface she legitimately owns is deliberately NOT in this
 * list: /safety (legacy personal aliases), /emergency, /safe-journeys,
 * /emergency-contacts, /safety-profile, /auth.
 *
 * `/safety` and `/safety-escalations` are excluded from the blanket block
 * because /safety carries the legacy personal SOS and journey endpoints, but
 * each of them additionally refuses a WOMEN_USER on their responder-only
 * routes, in the router that owns those routes.
 */
const INTERNAL_PLATFORM_MODULES = [
  ['/users', userRoutes, 'user-management'],
  ['/cases', caseRoutes, 'cases'],
  ['/documents', documentRoutes, 'documents'],
  ['/workflow', workflowRoutes, 'workflow'],
  ['/evidence', evidenceRoutes, 'evidence'],
  ['/audit', auditRoutes, 'audit'],
  ['/security', securityRoutes, 'security'],
  ['/breakglass', breakglassRoutes, 'breakglass'],
  ['/sharing', sharingRoutes, 'sharing'],
  ['/ai', aiRoutes, 'ai'],
  ['/admin', adminRoutes, 'admin'],
  ['/forensic-requests', forensicRoutes, 'forensic'],
  ['/senior-reviews', seniorReviewRoutes, 'senior-reviews'],
  ['/legal-reviews', legalReviewRoutes, 'legal-reviews'],
  ['/super-reviews', superReviewRoutes, 'super-reviews'],
  ['/court-reviews', courtReviewRoutes, 'court-reviews'],
];

router.use('/auth', authRoutes);

// The personal safety surface stays reachable for WOMEN_USER. Mounted before
// the platform block so the boundary is explicit rather than incidental.
router.use('/safety', safetyRoutes);
router.use('/emergency', emergencyRoutes);
router.use('/emergency-contacts', emergencyContactsRoutes);
router.use('/safe-journeys', safeJourneysRoutes);
// Address lookup for the personal-safety surface. Kept OUT of the internal
// platform block below so a WOMEN_USER (whose location this serves) is not
// refused by the boundary.
router.use('/geo', geoRoutes);
router.use('/safety-profile', safetyProfileRoutes);

// Refuse a survivor the entire internal platform, then mount it.
//
// The order here is load-bearing: authenticate -> denyWomenUser -> sub-router.
//
//   * authenticate MUST run first. The boundary decides on `req.user.role`, and
//     req.user does not exist until the token has been verified. Mounted after
//     the sub-router's own guards, the boundary would see an empty req.user and
//     pass a WOMEN_USER straight through.
//
// denyWomenUser is passed INSIDE the path-scoped `use`, not attached to the
// sub-router with `platformRouter.use(...)`. Express runs middleware in
// registration order and each of these files already carries per-route
// `requirePermission` guards, so a guard appended to the sub-router would run
// AFTER them: still a 403, but a generic "Insufficient permissions" from the
// permission layer rather than the explicit personal-safety boundary, and the
// boundary would silently depend on no earlier guard existing.
//
// Mounted here the refusal runs ahead of every per-route guard and every
// controller, and it also covers the routes that had no guard of their own
// (workflow, sharing, and most of ai).
//
// One visible consequence: an ANONYMOUS request to a URL that does not exist
// under one of these modules is answered 401 rather than 404, because the
// module is now authenticated as a whole. For any signed-in user the JSON 404
// contract is unchanged, and an anonymous caller learns nothing about which
// module URLs exist.
INTERNAL_PLATFORM_MODULES.forEach(([path, platformRouter, moduleName]) => {
  router.use(path, authenticate, denyWomenUser(moduleName), platformRouter);
});

// /safety-escalations is the responder review queue. A woman may raise
// attention on her own journey through her own journey route; she may never
// read the queue of escalations belonging to other women.
router.use('/safety-escalations', authenticate, denyWomenUser('safety-escalations'), safetyEscalationsRoutes);

module.exports = router;
