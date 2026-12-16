/**
 * Workflow definitions source.
 *
 * The previous implementation hardcoded workflows inside this module. The
 * configurable engine now keeps definitions as versioned database documents,
 * seeded from ./seedDefinitions.js on first use.
 */
module.exports = require('./seedDefinitions');