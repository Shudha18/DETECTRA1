/**
 * Server-controlled workflow STATUS transitions.
 *
 * Workflow actions (SUBMIT/FORWARD/APPROVE/...) are interpreted by the
 * workflow service against the active step and are additionally constrained
 * by this instance-status transition map. The client can never set a
 * workflow status directly.
 */
const { WORKFLOW_STATUSES, WORKFLOW_STATUS_TRANSITIONS } = require('../utils/constants');

module.exports = {
  WORKFLOW_STATUSES,
  WORKFLOW_STATUS_TRANSITIONS,
};