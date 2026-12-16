/**
 * Central model registration.
 * Every mongoose model must be loaded here (for side effects) so that
 * population of any referenced collection works across the app.
 */
require('./User');
require('./Document');
require('./Evidence');
require('./EvidenceCounter');
require('./ChainOfCustody');
require('./AuditLog');
require('./AuditMeta');
require('./SecurityAlert');
require('./BreakGlassRequest');
require('./Case');
require('./CaseCounter');
require('./DocumentCounter');
require('./Permission');
require('./SafetyReport');
require('./Workflow');
require('./WorkflowDefinition');
require('./WorkflowInstance');
require('./WorkflowDelegation');
require('./EmergencyEvent');
require('./EmergencyContact');
require('./SafeJourney');
require('./SafetyProfile');
require('./SafetyEscalation');
require('./ForensicExaminationRequest');
require('./ForensicRequestCounter');
require('./SearchIndex');
require('./AIConversation');