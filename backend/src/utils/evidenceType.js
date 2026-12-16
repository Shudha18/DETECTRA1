/**
 * Centralized evidence configuration.
 *
 * Canonical values live in `utils/constants.js` so the whole application
 * shares a single source of truth. This module is a convenient, stable import
 * point for evidence type/status/custody metadata and derived label maps.
 */
const {
  EVIDENCE_TYPES,
  EVIDENCE_STATUSES,
  EVIDENCE_STATUS_TRANSITIONS,
  CUSTODY_EVENT_TYPES,
} = require('./constants');

module.exports = {
  EVIDENCE_TYPES,
  EVIDENCE_STATUSES,
  EVIDENCE_STATUS_TRANSITIONS,
  CUSTODY_EVENT_TYPES,
};