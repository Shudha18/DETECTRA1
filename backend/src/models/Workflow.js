/**
 * Backward-compatible alias.
 *
 * The original hardcoded, document-centric Workflow model has been replaced
 * by the configurable engine models:
 *   - WorkflowDefinition (versioned rules + steps)
 *   - WorkflowInstance   (running snapshot + immutable history)
 *   - WorkflowDelegation (auditable delegation)
 */
module.exports = require('./WorkflowInstance');