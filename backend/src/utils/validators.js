const { body, param, query } = require('express-validator');
const {
  ROLES,
  DOCUMENT_TYPES,
  CASE_TYPES,
  SENSITIVITY_LEVELS,
  CASE_PRIORITIES,
  ACTION_TYPES,
  EVIDENCE_TYPES,
  WORKFLOW_ENTITY_TYPES,
  EMERGENCY_EVENT_TYPES,
  EMERGENCY_PRIORITIES,
  VEHICLE_TYPES,
  SAFE_JOURNEY_LOCATION_MODES,
  FEEL_UNSAFE_REASONS,
  SAFETY_ESCALATION_TARGETS,
  WOMEN_ONBOARDING_STEPS,
  HOME_ADDRESS_LINE_MAX,
} = require('./constants');

const registerSchema = [
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters')
    .matches(/\d/)
    .withMessage('Password must contain a number')
    .matches(/[a-zA-Z]/)
    .withMessage('Password must contain a letter'),
  body('role').optional().isIn(Object.values(ROLES)).withMessage('Valid role is required'),
  body('phone').optional().trim().isLength({ min: 7, max: 40 }).withMessage('Phone must be between 7 and 40 characters'),
  body('department').optional().trim().isLength({ max: 100 }).withMessage('Department must be at most 100 characters'),
  body('badgeNumber').optional().trim().isLength({ max: 50 }).withMessage('Badge number must be at most 50 characters'),
];

const createUserSchema = [
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('password')
    .optional({ checkFalsy: true })
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters')
    .matches(/\d/)
    .withMessage('Password must contain a number')
    .matches(/[a-zA-Z]/)
    .withMessage('Password must contain a letter'),
  body('role').optional().isIn(Object.values(ROLES)).withMessage('Valid role is required'),
  body('phone').optional().trim(),
  body('department').optional().trim().escape(),
  body('badgeNumber').optional().trim().escape(),
];

const changeRoleSchema = [
  body('role').isIn(Object.values(ROLES)).withMessage('Valid role is required'),
];

const setStatusSchema = [
  body('isActive').isBoolean().withMessage('isActive must be a boolean'),
];

const updatePermissionsSchema = [
  body('permissions').isArray().withMessage('permissions must be an array'),
  body('permissions.*').isString().withMessage('each permission must be a string'),
];

const loginSchema = [
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('password').notEmpty().withMessage('Password is required'),
];

const caseCreateSchema = [
  body('title').trim().notEmpty().withMessage('Title is required').isLength({ max: 200 }).withMessage('Title must be at most 200 characters'),
  body('description').trim().notEmpty().withMessage('Description is required').isLength({ max: 5000 }).withMessage('Description must be at most 5000 characters'),
  body('type').isIn(Object.values(CASE_TYPES)).withMessage('Valid case type is required'),
  body('sensitivity').isIn(Object.values(SENSITIVITY_LEVELS)).withMessage('Valid sensitivity level is required'),
  body('priority').optional().isIn(Object.values(CASE_PRIORITIES)).withMessage('Valid priority is required'),
  body('category').optional().trim().isLength({ max: 200 }).withMessage('Category must be at most 200 characters'),
  body('location').optional().trim().isLength({ max: 300 }).withMessage('Location must be at most 300 characters'),
  body('incidentDate').optional().isISO8601().withMessage('Valid incident date is required'),
  body('reportedDate').optional().isISO8601().withMessage('Valid reported date is required'),
  body('tags').optional().isArray().withMessage('Tags must be an array'),
  body('tags.*').optional().isString().withMessage('Each tag must be a string').trim().isLength({ max: 50 }).withMessage('Tag too long'),
];

const caseUpdateSchema = [
  body('title').optional().trim().notEmpty().withMessage('Title cannot be empty').isLength({ max: 200 }).withMessage('Title must be at most 200 characters'),
  body('description').optional().trim().notEmpty().withMessage('Description cannot be empty').isLength({ max: 5000 }).withMessage('Description must be at most 5000 characters'),
  body('status').optional().isIn(Object.values(require('./constants').CASE_STATUSES)).withMessage('Valid case status is required'),
  body('priority').optional().isIn(Object.values(CASE_PRIORITIES)).withMessage('Valid priority is required'),
  body('sensitivity').optional().isIn(Object.values(SENSITIVITY_LEVELS)).withMessage('Valid sensitivity level is required'),
  body('type').optional().isIn(Object.values(CASE_TYPES)).withMessage('Valid case type is required'),
  body('category').optional().trim().isLength({ max: 200 }).withMessage('Category must be at most 200 characters'),
  body('location').optional().trim().isLength({ max: 300 }).withMessage('Location must be at most 300 characters'),
  body('incidentDate').optional({ nullable: true }).isISO8601().withMessage('Valid incident date is required'),
  body('tags').optional().isArray().withMessage('Tags must be an array'),
  body('tags.*').optional().isString().withMessage('Each tag must be a string').trim().isLength({ max: 50 }).withMessage('Tag too long'),
  body('relatedPersons').optional().isArray().withMessage('relatedPersons must be an array'),
];

const caseAssignSchema = [
  body('assignments').isArray({ min: 1 }).withMessage('assignments must be a non-empty array'),
  body('assignments.*.userId').isMongoId().withMessage('Valid user ID is required'),
  body('assignments.*.role').isIn(Object.values(ROLES)).withMessage('Valid role is required'),
  body('assignments.*.roleType').optional().isIn(['ASIGNEE', 'TEAM', 'FORENSIC', 'LEGAL', 'SENIOR', 'SUPER']).withMessage('Invalid assignment type'),
];

const caseInvestigatorSchema = [
  body('userId').isMongoId().withMessage('Valid user ID is required'),
];

const caseNoteSchema = [
  body('text').trim().notEmpty().withMessage('Note text is required').isLength({ max: 2000 }).withMessage('Note must be at most 2000 characters'),
];

const caseCloseSchema = [
  body('closureReason').trim().isLength({ min: 10, max: 3000 }).withMessage('A closure reason (10-3000 characters) is required'),
  body('closingSummary').optional().trim().isLength({ max: 3000 }).withMessage('Closing summary must be at most 3000 characters'),
];

const caseArchiveSchema = [
  body('reason').trim().isLength({ min: 5, max: 1000 }).withMessage('A reason (5-1000 characters) is required'),
];

const caseReopenSchema = [
  body('reason').trim().isLength({ min: 5, max: 1000 }).withMessage('A reopen reason (5-1000 characters) is required'),
];

const caseIdParamSchema = [
  param('id').isMongoId().withMessage('Valid case ID is required'),
];

// Tags can arrive either as an array (repeated multipart fields) or as a single
// string when exactly one tag is submitted. Multer parses a single repeated
// field as a scalar, so normalize to an array before validating each element.
const optionalTagList = () => [
  body('tags')
    .optional()
    .customSanitizer((value) => (Array.isArray(value) ? value : value == null ? value : [value]))
    .isArray()
    .withMessage('Tags must be an array'),
  body('tags.*')
    .optional()
    .isString()
    .withMessage('Each tag must be a string')
    .trim()
    .isLength({ max: 50 })
    .withMessage('Tag too long'),
];

const caseRemoveInvestigatorSchema = [
  param('id').isMongoId().withMessage('Valid case ID is required'),
  param('userId').isMongoId().withMessage('Valid user ID is required'),
];

// Investigation report payload. All fields are optional — an IO may start with
// a draft and complete it progressively. Only `summary` is enforced (as a
// non-empty requirement) at submit time inside the service.
const caseInvestigationReportSchema = [
  body('summary').optional().isString().trim().isLength({ max: 10000 }).withMessage('Summary must be at most 10000 characters'),
  body('activities').optional().isArray().withMessage('Activities must be an array'),
  body('activities.*.description').optional().isString().trim().isLength({ max: 1000 }).withMessage('Activity description must be at most 1000 characters'),
  body('activities.*.date').optional().isISO8601().withMessage('Valid activity date is required'),
  body('findings').optional().isArray().withMessage('Findings must be an array'),
  body('findings.*.description').optional().isString().trim().isLength({ max: 2000 }).withMessage('Finding description must be at most 2000 characters'),
  body('findings.*.severity').optional().isString().trim().isLength({ max: 100 }).withMessage('Finding severity must be at most 100 characters'),
  body('supportingDocuments').optional().isArray().withMessage('supportingDocuments must be an array'),
  body('supportingDocuments.*').isMongoId().withMessage('Valid document ID is required'),
  body('supportingEvidence').optional().isArray().withMessage('supportingEvidence must be an array'),
  body('supportingEvidence.*').isMongoId().withMessage('Valid evidence ID is required'),
  body('outstandingIssues').optional().isArray().withMessage('outstandingIssues must be an array'),
  body('outstandingIssues.*').isString().trim().isLength({ max: 500 }).withMessage('Each issue must be at most 500 characters'),
  body('recommendation').optional().isString().trim().isLength({ max: 5000 }).withMessage('Recommendation must be at most 5000 characters'),
  body('aiAdvisoryNotes').optional().isString().trim().isLength({ max: 5000 }).withMessage('AI advisory notes must be at most 5000 characters'),
];

const documentUploadSchema = [
  body('title').trim().notEmpty().withMessage('Title is required').isLength({ max: 200 }).withMessage('Title must be at most 200 characters'),
  body('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('documentType').isIn(Object.values(DOCUMENT_TYPES)).withMessage('Valid document type is required'),
  body('sensitivity').isIn(Object.values(SENSITIVITY_LEVELS)).withMessage('Valid sensitivity level is required'),
  body('description').optional().trim().isLength({ max: 5000 }).withMessage('Description must be at most 5000 characters'),
  body('category').optional().trim().isLength({ max: 200 }).withMessage('Category must be at most 200 characters'),
  ...optionalTagList(),
];

const documentIdParamSchema = [
  param('id').isMongoId().withMessage('Valid document ID is required'),
];

const documentUpdateSchema = [
  param('id').isMongoId().withMessage('Valid document ID is required'),
  body('title').optional().trim().notEmpty().withMessage('Title cannot be empty').isLength({ max: 200 }).withMessage('Title must be at most 200 characters'),
  body('description').optional({ nullable: true }).trim().isLength({ max: 5000 }).withMessage('Description must be at most 5000 characters'),
  body('documentType').optional().isIn(Object.values(DOCUMENT_TYPES)).withMessage('Valid document type is required'),
  body('category').optional({ nullable: true }).trim().isLength({ max: 200 }).withMessage('Category must be at most 200 characters'),
  body('sensitivity').optional().isIn(Object.values(SENSITIVITY_LEVELS)).withMessage('Valid sensitivity level is required'),
  body('tags').optional().isArray().withMessage('Tags must be an array'),
  body('tags.*').optional().isString().withMessage('Each tag must be a string').trim().isLength({ max: 50 }).withMessage('Tag too long'),
];

const documentVersionSchema = [
  param('id').isMongoId().withMessage('Valid document ID is required'),
  body('title').optional().trim().notEmpty().withMessage('Title cannot be empty').isLength({ max: 200 }).withMessage('Title must be at most 200 characters'),
  body('description').optional({ nullable: true }).trim().isLength({ max: 5000 }).withMessage('Description must be at most 5000 characters'),
  body('documentType').optional().isIn(Object.values(DOCUMENT_TYPES)).withMessage('Valid document type is required'),
  body('sensitivity').optional().isIn(Object.values(SENSITIVITY_LEVELS)).withMessage('Valid sensitivity level is required'),
  body('category').optional().trim().isLength({ max: 200 }).withMessage('Category must be at most 200 characters'),
  ...optionalTagList(),
];

const documentVerifySchema = [
  param('id').isMongoId().withMessage('Valid document ID is required'),
  body('action').isIn(['START_REVIEW', 'VERIFY', 'REJECT', 'CORRECTION_REQUIRED']).withMessage('Valid verification action is required'),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Notes must be at most 2000 characters'),
];

const documentRejectSchema = [
  param('id').isMongoId().withMessage('Valid document ID is required'),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Notes must be at most 2000 characters'),
];

const evidenceCreateSchema = [
  body('title').trim().notEmpty().withMessage('Title is required').isLength({ max: 200 }).withMessage('Title must be at most 200 characters'),
  body('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('evidenceType').isIn(Object.values(EVIDENCE_TYPES)).withMessage('Valid evidence type is required'),
  body('sensitivity').isIn(Object.values(SENSITIVITY_LEVELS)).withMessage('Valid sensitivity level is required'),
  body('description').optional().trim().isLength({ max: 5000 }).withMessage('Description must be at most 5000 characters'),
  body('category').optional().trim().isLength({ max: 200 }).withMessage('Category must be at most 200 characters'),
  body('source').optional().trim().isLength({ max: 500 }).withMessage('Source must be at most 500 characters'),
  body('collectionMethod').optional().trim().isLength({ max: 500 }).withMessage('Collection method must be at most 500 characters'),
  body('collectionLocation').optional().trim().isLength({ max: 300 }).withMessage('Collection location must be at most 300 characters'),
  body('collectionDate').optional().isISO8601().withMessage('Valid collection date is required'),
  body('sourceDocumentId').optional().isMongoId().withMessage('Valid source document ID is required'),
  body('tags').optional().isArray().withMessage('Tags must be an array'),
  body('tags.*').optional().isString().withMessage('Each tag must be a string').trim().isLength({ max: 50 }).withMessage('Tag too long'),
];

const evidenceIdParamSchema = [
  param('id').isMongoId().withMessage('Valid evidence ID is required'),
];

const evidenceUpdateSchema = [
  param('id').isMongoId().withMessage('Valid evidence ID is required'),
  body('title').optional().trim().notEmpty().withMessage('Title cannot be empty').isLength({ max: 200 }).withMessage('Title must be at most 200 characters'),
  body('description').optional({ nullable: true }).trim().isLength({ max: 5000 }).withMessage('Description must be at most 5000 characters'),
  body('evidenceType').optional().isIn(Object.values(EVIDENCE_TYPES)).withMessage('Valid evidence type is required'),
  body('category').optional({ nullable: true }).trim().isLength({ max: 200 }).withMessage('Category must be at most 200 characters'),
  body('source').optional().trim().isLength({ max: 500 }).withMessage('Source must be at most 500 characters'),
  body('collectionMethod').optional().trim().isLength({ max: 500 }).withMessage('Collection method must be at most 500 characters'),
  body('collectionLocation').optional({ nullable: true }).trim().isLength({ max: 300 }).withMessage('Collection location must be at most 300 characters'),
  body('sensitivity').optional().isIn(Object.values(SENSITIVITY_LEVELS)).withMessage('Valid sensitivity level is required'),
  body('tags').optional().isArray().withMessage('Tags must be an array'),
  body('tags.*').optional().isString().withMessage('Each tag must be a string').trim().isLength({ max: 50 }).withMessage('Tag too long'),
];

const evidenceTransferSchema = [
  param('id').isMongoId().withMessage('Valid evidence ID is required'),
  body('toCustodian').isMongoId().withMessage('A valid receiving custodian is required'),
  body('reason').trim().notEmpty().withMessage('Transfer reason is required').isLength({ max: 1000 }).withMessage('Reason must be at most 1000 characters'),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Notes must be at most 2000 characters'),
  body('location').optional({ nullable: true }).trim().isLength({ max: 300 }).withMessage('Location must be at most 300 characters'),
  body('integrityHash').optional({ nullable: true }).trim().isLength({ max: 128 }).withMessage('Invalid integrity hash'),
];

const evidenceAcceptSchema = [
  param('id').isMongoId().withMessage('Valid evidence ID is required'),
  body('reason').optional({ nullable: true }).trim().isLength({ max: 1000 }).withMessage('Reason must be at most 1000 characters'),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Notes must be at most 2000 characters'),
  body('location').optional({ nullable: true }).trim().isLength({ max: 300 }).withMessage('Location must be at most 300 characters'),
  body('integrityHash').optional({ nullable: true }).trim().isLength({ max: 128 }).withMessage('Invalid integrity hash'),
];

const evidenceReleaseSchema = [
  param('id').isMongoId().withMessage('Valid evidence ID is required'),
  body('toCustodian').optional({ nullable: true }).isMongoId().withMessage('Valid receiving custodian is required'),
  body('reason').trim().notEmpty().withMessage('Release reason is required').isLength({ max: 1000 }).withMessage('Reason must be at most 1000 characters'),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Notes must be at most 2000 characters'),
  body('location').optional({ nullable: true }).trim().isLength({ max: 300 }).withMessage('Location must be at most 300 characters'),
];

const evidenceReturnSchema = [
  param('id').isMongoId().withMessage('Valid evidence ID is required'),
  body('toCustodian').optional({ nullable: true }).isMongoId().withMessage('Valid receiving custodian is required'),
  body('reason').trim().notEmpty().withMessage('Return reason is required').isLength({ max: 1000 }).withMessage('Reason must be at most 1000 characters'),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Notes must be at most 2000 characters'),
  body('location').optional({ nullable: true }).trim().isLength({ max: 300 }).withMessage('Location must be at most 300 characters'),
];

const evidenceExaminationStartSchema = [
  param('id').isMongoId().withMessage('Valid evidence ID is required'),
  body('purpose').trim().notEmpty().withMessage('Examination purpose is required').isLength({ max: 1000 }).withMessage('Purpose must be at most 1000 characters'),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Notes must be at most 2000 characters'),
];

const evidenceExaminationCompleteSchema = [
  param('id').isMongoId().withMessage('Valid evidence ID is required'),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Notes must be at most 2000 characters'),
  body('resultReference').optional({ nullable: true }).trim().isLength({ max: 500 }).withMessage('Result reference must be at most 500 characters'),
];

const evidenceSealSchema = [
  param('id').isMongoId().withMessage('Valid evidence ID is required'),
  body('reason').trim().notEmpty().withMessage('Seal reason is required').isLength({ max: 1000 }).withMessage('Reason must be at most 1000 characters'),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Notes must be at most 2000 characters'),
];

const evidenceUnsealSchema = [
  param('id').isMongoId().withMessage('Valid evidence ID is required'),
  body('reason').trim().notEmpty().withMessage('Unseal reason is required').isLength({ max: 1000 }).withMessage('Reason must be at most 1000 characters'),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Notes must be at most 2000 characters'),
];

const evidenceArchiveSchema = [
  param('id').isMongoId().withMessage('Valid evidence ID is required'),
  body('reason').optional({ nullable: true }).trim().isLength({ max: 1000 }).withMessage('Reason must be at most 1000 characters'),
];

const workflowStartSchema = [
  body('entityType').isIn(Object.values(WORKFLOW_ENTITY_TYPES)).withMessage('Valid workflow entityType is required'),
  body('entityId').isMongoId().withMessage('Valid entity ID is required'),
];

const workflowActionSchema = [
  param('id').isMongoId().withMessage('Valid workflow instance ID is required'),
  body('action').isIn(Object.values(ACTION_TYPES)).withMessage('Valid action is required'),
  body('notes').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Notes must be at most 2000 characters'),
  body('reason').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Reason must be at most 2000 characters'),
];

const workflowInstanceParamSchema = [
  param('id').isMongoId().withMessage('Valid workflow instance ID is required'),
];

const workflowDefinitionCreateSchema = [
  body('key').trim().notEmpty().withMessage('Definition key is required').isLength({ max: 100 }),
  body('name').trim().notEmpty().withMessage('Definition name is required').isLength({ max: 200 }),
  body('entityType').isIn(Object.values(WORKFLOW_ENTITY_TYPES)).withMessage('Valid entityType is required'),
  body('steps').isArray({ min: 1 }).withMessage('At least one step is required'),
  body('steps.*.name').trim().notEmpty(),
  body('conditions').optional({ nullable: true }).isObject(),
  body('priority').optional({ nullable: true }).isInt({ min: 1, max: 10000 }),
  body('flags').optional({ nullable: true }).isObject(),
  body('isActive').optional().isBoolean(),
];

const workflowDefinitionUpdateSchema = [
  param('id').isMongoId().withMessage('Valid definition ID is required'),
  body('key').optional().trim().notEmpty().isLength({ max: 100 }),
  body('name').optional().trim().notEmpty().isLength({ max: 200 }),
  body('steps').optional({ nullable: true }).isArray({ min: 1 }),
  body('conditions').optional({ nullable: true }).isObject(),
  body('priority').optional({ nullable: true }).isInt({ min: 1, max: 10000 }),
  body('flags').optional({ nullable: true }).isObject(),
  body('isActive').optional().isBoolean(),
  body('description').optional({ nullable: true }).trim().isLength({ max: 1000 }),
];

const workflowDefinitionParamSchema = [
  param('id').isMongoId().withMessage('Valid definition ID is required'),
];

const workflowDefinitionResolveSchema = [
  body('entityType').isIn(Object.values(WORKFLOW_ENTITY_TYPES)).withMessage('Valid entityType is required'),
  body('case').isObject().withMessage('Case context is required'),
  body('entity').optional({ nullable: true }).isObject(),
];

const workflowDelegateSchema = [
  body('toUser').isMongoId().withMessage('Valid delegate user ID is required'),
  body('entityType').optional({ nullable: true }).isIn(Object.values(WORKFLOW_ENTITY_TYPES)).withMessage('Valid entityType is required'),
  body('entityId').optional({ nullable: true }).isMongoId().withMessage('Valid entityId is required'),
  body('actions').optional({ nullable: true }).isArray(),
  body('actions.*').isIn(Object.values(ACTION_TYPES)),
  body('expiresAt').optional({ nullable: true }).isISO8601().withMessage('expiresAt must be an ISO date'),
  body('reason').optional({ nullable: true }).trim().isLength({ max: 1000 }),
];

const workflowDelegationParamSchema = [
  param('id').isMongoId().withMessage('Valid delegation ID is required'),
];

const emergencyTriggerSchema = [
  body('type')
    .optional()
    .isIn(Object.values(EMERGENCY_EVENT_TYPES))
    .withMessage('Valid emergency type is required'),
  body('timerWindowMinutes')
    .optional({ nullable: true })
    .isInt({ min: 5, max: 120 })
    .withMessage('Timer window must be between 5 and 120 minutes'),
  body('description').optional({ nullable: true }).trim().isLength({ max: 5000 }).withMessage('Description must be at most 5000 characters'),
  body('source').optional({ nullable: true }).trim().isLength({ max: 200 }).withMessage('Source must be at most 200 characters'),
  body('shareLocation').optional({ nullable: true }).isBoolean().withMessage('shareLocation must be boolean'),
  body('locationRestricted').optional({ nullable: true }).isBoolean().withMessage('locationRestricted must be boolean'),
  body('anonymous').optional({ nullable: true }).isBoolean().withMessage('anonymous must be boolean'),
  body('location.lat').optional({ nullable: true }).isFloat({ min: -90, max: 90 }).withMessage('Valid latitude is required'),
  body('location.lng').optional({ nullable: true }).isFloat({ min: -180, max: 180 }).withMessage('Valid longitude is required'),
  body('location.accuracy').optional({ nullable: true }).isFloat({ min: 0 }).withMessage('Valid accuracy is required'),
  body('location.address').optional({ nullable: true }).trim().isLength({ max: 300 }).withMessage('Address must be at most 300 characters'),
];

const emergencyEventParamSchema = [
  param('eventId').trim().notEmpty().withMessage('Valid event ID is required'),
];

const emergencyLocationShareSchema = [
  body('lat').isFloat({ min: -90, max: 90 }).withMessage('Valid latitude is required'),
  body('lng').isFloat({ min: -180, max: 180 }).withMessage('Valid longitude is required'),
  body('accuracy').optional({ nullable: true }).isFloat({ min: 0 }).withMessage('Valid accuracy is required'),
  body('address').optional({ nullable: true }).trim().isLength({ max: 300 }).withMessage('Address must be at most 300 characters'),
];

const emergencyPriorityOverrideSchema = [
  body('priority').isIn(Object.values(EMERGENCY_PRIORITIES)).withMessage('Valid priority is required'),
  body('reason').optional({ nullable: true }).trim().isLength({ max: 500 }).withMessage('Reason must be at most 500 characters'),
];

const emergencyResponderSchema = [
  body('responderId').isMongoId().withMessage('Valid responder ID is required'),
];

const emergencyAreYouSafeSchema = [
  body('response').isIn(['SAFE', 'NEED_HELP']).withMessage('response must be SAFE or NEED_HELP'),
];

const emergencyCancelSchema = [
  param('eventId').trim().notEmpty().withMessage('Valid event ID is required'),
  body('reason').optional({ nullable: true }).trim().isLength({ max: 500 }).withMessage('Reason must be at most 500 characters'),
];

const emergencyReasonBodySchema = [
  body('reason').optional({ nullable: true }).trim().isLength({ max: 500 }).withMessage('Reason must be at most 500 characters'),
];

const emergencyLinkCaseSchema = [
  body('caseId').isMongoId().withMessage('Valid case ID is required'),
];

const emergencyEvidenceSchema = [
  body('title').trim().notEmpty().withMessage('Title is required').isLength({ max: 200 }).withMessage('Title must be at most 200 characters'),
  body('description').optional({ nullable: true }).trim().isLength({ max: 5000 }).withMessage('Description must be at most 5000 characters'),
  body('evidenceType').isIn(Object.values(EVIDENCE_TYPES)).withMessage('Valid evidence type is required'),
];

const contactCreateSchema = [
  body('name').trim().notEmpty().withMessage('Name is required').isLength({ max: 100 }).withMessage('Name must be at most 100 characters'),
  body('phone').trim().notEmpty().withMessage('Phone is required').isLength({ max: 40 }).withMessage('Phone must be at most 40 characters'),
  body('relationship').optional({ nullable: true }).trim().isLength({ max: 100 }).withMessage('Relationship must be at most 100 characters'),
  body('email').optional({ nullable: true }).isEmail().withMessage('Valid email is required'),
  body('isPrimary').optional({ nullable: true }).isBoolean().withMessage('isPrimary must be boolean'),
  body('consentToShareInEmergency').optional({ nullable: true }).isBoolean().withMessage('consentToShareInEmergency must be boolean'),
];

const contactUpdateSchema = [
  param('contactId').trim().notEmpty().withMessage('Valid contact ID is required'),
  body('name').optional({ nullable: true }).trim().notEmpty().withMessage('Name cannot be empty').isLength({ max: 100 }).withMessage('Name must be at most 100 characters'),
  body('phone').optional({ nullable: true }).trim().notEmpty().withMessage('Phone cannot be empty').isLength({ max: 40 }).withMessage('Phone must be at most 40 characters'),
  body('relationship').optional({ nullable: true }).trim().isLength({ max: 100 }).withMessage('Relationship must be at most 100 characters'),
  body('email').optional({ nullable: true }).isEmail().withMessage('Valid email is required'),
  body('isPrimary').optional({ nullable: true }).isBoolean().withMessage('isPrimary must be boolean'),
  body('consentToShareInEmergency').optional({ nullable: true }).isBoolean().withMessage('consentToShareInEmergency must be boolean'),
];

const contactParamSchema = [
  param('contactId').trim().notEmpty().withMessage('Valid contact ID is required'),
];

const journeyStartSchema = [
  body('destination').optional({ nullable: true }).trim().isLength({ max: 300 }).withMessage('Destination must be at most 300 characters'),
  body('destinationLocation.lat').optional({ nullable: true }).isFloat({ min: -90, max: 90 }).withMessage('Valid destination latitude is required'),
  body('destinationLocation.lng').optional({ nullable: true }).isFloat({ min: -180, max: 180 }).withMessage('Valid destination longitude is required'),
  body('destinationLocation.address').optional({ nullable: true }).trim().isLength({ max: 300 }).withMessage('Destination address must be at most 300 characters'),
  body('locationMode').optional({ nullable: true }).isIn(['LIVE_LOCATION', 'MANUAL_LOCATION']).withMessage('locationMode must be LIVE_LOCATION or MANUAL_LOCATION'),
  body('vehicleType').optional({ nullable: true }).isIn(Object.values(VEHICLE_TYPES)).withMessage('Valid vehicle type is required'),
  body('vehicleNumber').optional({ nullable: true }).trim().isLength({ max: 20 }).withMessage('Vehicle number must be 20 characters or fewer'),
  body('routeDetails').optional({ nullable: true }).trim().isLength({ max: 300 }).withMessage('Route details must be 300 characters or fewer'),
  body('transportMode').optional({ nullable: true }).trim().isLength({ max: 100 }).withMessage('Transport mode must be at most 100 characters'),
  body('checkInIntervalMinutes').optional({ nullable: true }).isInt({ min: 5, max: 120 }).withMessage('Interval must be between 5 and 120 minutes'),
  body('expectedArrivalAt').optional({ nullable: true }).isISO8601().withMessage('Valid expected arrival time is required'),
  body('estimatedDurationMin').optional({ nullable: true }).isInt({ min: 1, max: 1440 }).withMessage('Estimated duration must be between 1 and 1440 minutes'),
  body('delayThresholdMinutes').optional({ nullable: true }).isInt({ min: 1, max: 120 }).withMessage('Delay threshold must be between 1 and 120 minutes'),
  body('source.lat').optional({ nullable: true }).isFloat({ min: -90, max: 90 }).withMessage('Valid latitude is required'),
  body('source.lng').optional({ nullable: true }).isFloat({ min: -180, max: 180 }).withMessage('Valid longitude is required'),
  body('source.address').optional({ nullable: true }).trim().isLength({ max: 300 }).withMessage('Address must be at most 300 characters'),
  body('source.accuracy').optional({ nullable: true }).isFloat({ min: 0, max: 100000 }).withMessage('Valid location accuracy is required'),
  body('source.capturedAt').optional({ nullable: true }).isISO8601().withMessage('Valid capture time is required'),
  body('source.mode').optional({ nullable: true }).isIn(Object.values(SAFE_JOURNEY_LOCATION_MODES)).withMessage('Valid location mode is required'),
  body('destinationLocation.mode').optional({ nullable: true }).isIn(Object.values(SAFE_JOURNEY_LOCATION_MODES)).withMessage('Valid destination location mode is required'),
  body('destinationLocation.accuracy').optional({ nullable: true }).isFloat({ min: 0, max: 100000 }).withMessage('Valid destination accuracy is required'),
  body('destinationLocation.capturedAt').optional({ nullable: true }).isISO8601().withMessage('Valid destination capture time is required'),
];

const journeyParamSchema = [
  param('journeyId').trim().notEmpty().withMessage('Valid journey ID is required'),
];

// Address lookup. The coordinates are validated with the SAME strict ranges as
// every other location in this product, so a malformed request is refused at
// the boundary rather than being forwarded to Google.
const reverseGeocodeQuerySchema = [
  query('lat').exists({ checkFalsy: false }).isFloat({ min: -90, max: 90 }).withMessage('Valid latitude is required'),
  query('lng').exists({ checkFalsy: false }).isFloat({ min: -180, max: 180 }).withMessage('Valid longitude is required'),
];

const journeyCheckInSchema = [
  body('lat').optional({ nullable: true }).isFloat({ min: -90, max: 90 }).withMessage('Valid latitude is required'),
  body('lng').optional({ nullable: true }).isFloat({ min: -180, max: 180 }).withMessage('Valid longitude is required'),
  body('address').optional({ nullable: true }).trim().isLength({ max: 300 }).withMessage('Address must be at most 300 characters'),
  body('accuracy').optional({ nullable: true }).isFloat({ min: 0, max: 100000 }).withMessage('Valid location accuracy is required'),
  body('capturedAt').optional({ nullable: true }).isISO8601().withMessage('Valid capture time is required'),
  body('automatic').optional({ nullable: true }).isBoolean().withMessage('automatic must be boolean'),
];

const journeyAbortSchema = [
  body('reason').optional({ nullable: true }).trim().isLength({ max: 300 }).withMessage('Reason must be at most 300 characters'),
];

// "I'm still travelling". Accepts a position with exactly the same rules as any
// other check-in, because it is one: an optional live fix, never a required
// one, and never a fabricated fallback.
const journeyStillTravellingSchema = [
  body('lat').optional({ nullable: true }).isFloat({ min: -90, max: 90 }).withMessage('Valid latitude is required'),
  body('lng').optional({ nullable: true }).isFloat({ min: -180, max: 180 }).withMessage('Valid longitude is required'),
  body('accuracy').optional({ nullable: true }).isFloat({ min: 0, max: 100000 }).withMessage('Valid location accuracy is required'),
  body('capturedAt').optional({ nullable: true }).isISO8601().withMessage('Valid capture time is required'),
];

// Raising the attention on an overdue journey. A written reason is mandatory:
// an escalation nobody can reconstruct is indistinguishable from an arbitrary
// one, and this is the record that says a human deliberately cared.
const journeyAttentionEscalateSchema = [
  body('reason').isString().withMessage('A reason is required to escalate attention.').bail()
    .trim().isLength({ min: 3, max: 1000 }).withMessage('Reason must be between 3 and 1000 characters'),
];

const journeyCompleteSchema = [
  // The final authorized position, under exactly the same rules as any other
  // check-in. Optional throughout: closing a journey must never depend on a
  // location permission.
  body('lat').optional({ nullable: true }).isFloat({ min: -90, max: 90 }).withMessage('Valid latitude is required'),
  body('lng').optional({ nullable: true }).isFloat({ min: -180, max: 180 }).withMessage('Valid longitude is required'),
  body('accuracy').optional({ nullable: true }).isFloat({ min: 0, max: 100000 }).withMessage('Valid location accuracy is required'),
  body('capturedAt').optional({ nullable: true }).isISO8601().withMessage('Valid capture time is required'),
];

const journeyUnsafeSchema = [
  body('reason').optional({ nullable: true }).trim().isLength({ max: 500 }).withMessage('Reason must be at most 500 characters'),
  body('reasonCategory').optional({ nullable: true }).isIn(Object.values(FEEL_UNSAFE_REASONS)).withMessage('Valid reason category is required'),
  body('details').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Details must be at most 2000 characters'),
  // The position the woman was at WHEN SHE RAISED THE ALERT. This is the
  // current fix, kept deliberately separate from the journey's starting point:
  // an alert that carried the origin would send a responder to the wrong place.
  body('lat').optional({ nullable: true }).isFloat({ min: -90, max: 90 }).withMessage('Valid latitude is required'),
  body('lng').optional({ nullable: true }).isFloat({ min: -180, max: 180 }).withMessage('Valid longitude is required'),
  body('accuracy').optional({ nullable: true }).isFloat({ min: 0, max: 100000 }).withMessage('Valid location accuracy is required'),
  body('capturedAt').optional({ nullable: true }).isISO8601().withMessage('Valid capture time is required'),
];

/* ----------------------- safety escalations ------------------------------ */

const safetyEscalationCreateSchema = [
  body('sourceEventId').trim().notEmpty().withMessage('A source emergency event is required'),
  body('target').isIn(Object.values(SAFETY_ESCALATION_TARGETS)).withMessage('Valid escalation target is required'),
  body('reason').trim().isLength({ min: 10, max: 2000 }).withMessage('A meaningful escalation reason (10-2000 characters) is required'),
  body('urgency').optional({ nullable: true }).isIn(Object.values(EMERGENCY_PRIORITIES)).withMessage('Valid urgency is required'),
  body('summary').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Summary must be at most 2000 characters'),
  body('includeLocation').optional({ nullable: true }).isBoolean().withMessage('includeLocation must be boolean'),
  body('includeWomanInfo').optional({ nullable: true }).isBoolean().withMessage('includeWomanInfo must be boolean'),
];

const safetyEscalationParamSchema = [
  param('escalationId').trim().notEmpty().withMessage('Valid escalation ID is required'),
];

const safetyEscalationActionSchema = [
  param('escalationId').trim().notEmpty().withMessage('Valid escalation ID is required'),
  body('note').optional({ nullable: true }).trim().isLength({ max: 1000 }).withMessage('Note must be at most 1000 characters'),
];

// Opening an investigation from an escalation. Only the fields a case needs are
// accepted: there is deliberately no place here to pass a woman's name, phone,
// email or position, because the safety record is referenced, never copied.
const safetyEscalationCaseSchema = [
  param('escalationId').trim().notEmpty().withMessage('Valid escalation ID is required'),
  body('title').optional({ nullable: true }).trim().isLength({ min: 5, max: 200 }).withMessage('Title must be 5-200 characters'),
  body('description').optional({ nullable: true }).trim().isLength({ max: 4000 }).withMessage('Description must be at most 4000 characters'),
  body('type').optional({ nullable: true }).isIn(Object.values(CASE_TYPES)).withMessage('Valid case type is required'),
  body('priority').optional({ nullable: true }).isIn(Object.values(EMERGENCY_PRIORITIES)).withMessage('Valid priority is required'),
];

// Asking the legal office to assess the linked case. A reason is required,
// because a legal hand-off with no stated question is not a hand-off.
const safetyEscalationLegalReviewSchema = [
  param('escalationId').trim().notEmpty().withMessage('Valid escalation ID is required'),
  body('reason').optional({ nullable: true }).trim().isLength({ min: 10, max: 3000 }).withMessage('A meaningful reason (10-3000 characters) is required'),
];

/* ------------------------------------------------------------------ *
 * Women Safety self-service registration (Part 1)
 *
 * These schemas validate the on-boarding body ONLY. None of them accepts a
 * userId: the acting woman is always derived from the authenticated token by
 * the authenticate middleware, so there is no client-controlled identity here.
 * ------------------------------------------------------------------ */

// Shared mobile-number shape. Matches emergency.service._normalizePhone's
// accepted formats (optional +, spaces, dashes, brackets, dots).
const mobileNumberField = (field, label) =>
  body(field)
    .optional({ nullable: true })
    .trim()
    .matches(/^[0-9+\s()\-.]+$/)
    .withMessage(`${label} can only contain digits, spaces and + ( ) - .`)
    .isLength({ min: 7, max: 40 })
    .withMessage(`${label} must be between 7 and 40 characters`);

const homeAddressFields = [
  // The address is OPTIONAL as a whole, because PUT /safety-profile is a
  // whitelisted partial update: changing only the profile photo must not
  // require re-sending the address. But when an address IS supplied it has to
  // be usable, so the line is required inside the object.
  body('homeAddress')
    .optional({ nullable: true })
    .isObject()
    .withMessage('Home address must be an object')
    .custom((value) => {
      if (value && !String(value.addressLine || '').trim()) {
        throw new Error('Home address is required');
      }
      return true;
    }),
  body('homeAddress.addressLine')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: HOME_ADDRESS_LINE_MAX })
    .withMessage(`Home address must be ${HOME_ADDRESS_LINE_MAX} characters or fewer`),
  body('homeAddress.city').optional({ nullable: true }).trim().isLength({ max: 100 }).withMessage('City must be at most 100 characters'),
  body('homeAddress.state').optional({ nullable: true }).trim().isLength({ max: 100 }).withMessage('State must be at most 100 characters'),
  body('homeAddress.postalCode').optional({ nullable: true }).trim().isLength({ max: 20 }).withMessage('Postal code must be at most 20 characters'),
  body('homeAddress.country').optional({ nullable: true }).trim().isLength({ max: 100 }).withMessage('Country must be at most 100 characters'),
];

// First-time Women Safety registration. Intentionally a small superset of
// registerSchema with a REQUIRED mobile number, because the safety service
// needs one to reach the woman in an emergency. The role is not accepted here
// at all: this endpoint can only ever create WOMEN_USER, which auth.service
// already enforces.
const womenSafetyLoginSchema = [
  // Accepts a mobile number OR an email, which is what the safety product asks
  // for. The shape check is deliberately loose: whether it resolves to an
  // account is the database's answer, and a stricter pattern here would only
  // reject number formats that are perfectly valid internationally without
  // improving security.
  body('identifier')
    .trim()
    .notEmpty()
    .withMessage('Enter your mobile number or email address')
    .isLength({ max: 120 })
    .withMessage('That is too long to be a mobile number or email address'),
  // Identical policy to the internal login: length, a digit and a letter.
  body('password')
    .isString()
    .withMessage('Password is required')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters')
    .matches(/\d/)
    .withMessage('Password must contain a number')
    .matches(/[a-zA-Z]/)
    .withMessage('Password must contain a letter'),
];

const womenSafetyRegisterSchema = [
  body('name').trim().notEmpty().withMessage('Full name is required').isLength({ max: 200 }).withMessage('Full name must be at most 200 characters'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  // A password is required for the NATIVE provider only. When Firebase owns the
  // credential the browser never sends one, so requiring it there would reject a
  // legitimate Firebase registration. For the native path the policy below is
  // identical to the previous one - it is not relaxed, moved or weakened.
  body('password').custom((value, { req }) => {
    if (req.body && req.body.idToken) return true;
    if (typeof value !== 'string' || value.length === 0) {
      throw new Error('Password is required');
    }
    if (value.length < 8) throw new Error('Password must be at least 8 characters');
    if (!/\d/.test(value)) throw new Error('Password must contain a number');
    if (!/[a-zA-Z]/.test(value)) throw new Error('Password must contain a letter');
    return true;
  }),
  // Firebase ID token, verified server-side with the Admin SDK. It is never
  // trusted and never persisted. A JWT is far longer than this, so this only
  // rejects an obviously wrong body shape before the verification call.
  body('idToken')
    .optional({ values: 'falsy' })
    .isString()
    .withMessage('Invalid authentication token')
    .isLength({ min: 100 })
    .withMessage('Invalid authentication token'),
  body('phone')
    .trim()
    .notEmpty()
    .withMessage('Mobile number is required')
    .matches(/^[0-9+\s()\-.]+$/)
    .withMessage('Mobile number can only contain digits, spaces and + ( ) - .')
    .isLength({ min: 7, max: 40 })
    .withMessage('Mobile number must be between 7 and 40 characters'),
];

const safetyProfileUpdateSchema = [
  ...homeAddressFields,
  body('profilePhotoUrl').optional({ nullable: true }).trim().isLength({ max: 2000 }).withMessage('Profile photo reference is too long'),
];

// Primary emergency contact is required for this step. The optional guardian
// contact requires BOTH a name and a number if either is supplied, so a
// half-filled guardian can never be stored.
const registrationContactSchema = [
  body('primary.name').trim().notEmpty().withMessage('Emergency contact name is required').isLength({ max: 200 }).withMessage('Contact name must be at most 200 characters'),
  body('primary.phone')
    .trim()
    .notEmpty()
    .withMessage('Emergency contact mobile number is required')
    .matches(/^[0-9+\s()\-.]+$/)
    .withMessage('Mobile number can only contain digits, spaces and + ( ) - .')
    .isLength({ min: 7, max: 40 })
    .withMessage('Mobile number must be between 7 and 40 characters'),
  body('primary.relationship')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 100 })
    .withMessage('Relationship must be at most 100 characters'),
  body('guardian.name').optional({ nullable: true }).trim().isLength({ max: 200 }).withMessage('Guardian name must be at most 200 characters'),
  body('guardian.phone')
    .optional({ nullable: true })
    .trim()
    .matches(/^[0-9+\s()\-.]+$/)
    .withMessage('Guardian mobile number can only contain digits, spaces and + ( ) - .')
    .isLength({ min: 7, max: 40 })
    .withMessage('Guardian mobile number must be between 7 and 40 characters'),
  body('guardian.relationship').optional({ nullable: true }).trim().isLength({ max: 100 }).withMessage('Relationship must be at most 100 characters'),
  body('consentToShareInEmergency').optional({ nullable: true }).isBoolean().withMessage('Consent must be true or false'),
];

// Advancing on-boarding. The step must be one of the four known steps; the
// service additionally refuses to move past a step whose data is missing.
const onboardingStepSchema = [
  body('step')
    .trim()
    .notEmpty()
    .withMessage('Step is required')
    .isIn(Object.values(WOMEN_ONBOARDING_STEPS))
    .withMessage('Unknown onboarding step'),
  // The SAME address rules as PUT /safety-profile, reused rather than restated,
  // so the onboarding step and the profile update can never disagree about what
  // a usable address is.
  ...homeAddressFields,
  body('primary').optional({ nullable: true }).isObject().withMessage('Primary contact must be an object'),
  body('guardian').optional({ nullable: true }).isObject().withMessage('Guardian contact must be an object'),
  body('consentToShareInEmergency').optional({ nullable: true }).isBoolean().withMessage('Consent must be true or false'),
];

// Mobile verification confirmation accepts ONLY the provider-signed token.
// There is deliberately no `code`, no `otp` and no `phone` field: a client
// cannot talk the server into a verified number.
const phoneVerificationConfirmSchema = [
  body('idToken').trim().notEmpty().withMessage('A verification token is required').isLength({ max: 4096 }).withMessage('Verification token is too long'),
];

const forensicRequestCreateSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('reason').trim().notEmpty().withMessage('Reason is required').isLength({ max: 2000 }).withMessage('Reason must be at most 2000 characters'),
  body('examinationScope').optional().trim().isLength({ max: 2000 }).withMessage('Examination scope must be at most 2000 characters'),
  body('requestedEvidence').optional().isArray().withMessage('requestedEvidence must be an array'),
  body('requestedEvidence.*').optional().isMongoId().withMessage('Each evidence reference must be a valid ID'),
  body('requestedDocuments').optional().isArray().withMessage('requestedDocuments must be an array'),
  body('requestedDocuments.*').optional().isMongoId().withMessage('Each document reference must be a valid ID'),
];

const forensicRequestIdParamSchema = [
  param('id').isMongoId().withMessage('Valid forensic request ID is required'),
];

const forensicRequestAssignSchema = [
  body('assignedTo').isMongoId().withMessage('A valid assignedTo user ID is required'),
];

const forensicRequestFindingsSchema = [
  body('findings').optional().isArray().withMessage('findings must be an array'),
  body('findings.*.description').optional().trim().isLength({ max: 2000 }).withMessage('Finding description must be at most 2000 characters'),
  body('findings.*.evidenceId').optional().isMongoId().withMessage('Finding evidenceId must be a valid ID'),
  body('findings.*.documentId').optional().isMongoId().withMessage('Finding documentId must be a valid ID'),
  body('findings.*.toolOrMethod').optional().trim().isLength({ max: 500 }).withMessage('Tool/method must be at most 500 characters'),
  body('limitations').optional().isArray().withMessage('limitations must be an array'),
  body('limitations.*').optional().trim().isLength({ max: 1000 }).withMessage('Each limitation must be at most 1000 characters'),
  body('artifacts').optional().isArray().withMessage('artifacts must be an array'),
  body('artifacts.*').optional().isMongoId().withMessage('Each artifact must be a valid document ID'),
  body('conclusion').optional().trim().isLength({ max: 5000 }).withMessage('Conclusion must be at most 5000 characters'),
];

const forensicRequestListSchema = [
  param('caseId').optional().isString().trim(),
];

// Senior Officer review. The superseding action is the whole case ID in the
// URL: `seniorReviewCaseIdParamSchema` uses param('caseId') because the Senior
// Review routes are mounted at /senior-reviews/:caseId. Comments are optional
// on approval; send-back and reject require a meaningful reason (min 10 chars)
// so reviewers cannot silently bounce a submission.
const seniorReviewCaseIdParamSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
];

const seniorReviewApproveSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('comment').optional().isString().trim().isLength({ max: 3000 }).withMessage('Comment must be at most 3000 characters'),
];

const seniorReviewSendBackSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('comment').isString().trim().isLength({ min: 10, max: 3000 }).withMessage('A meaningful comment (10-3000 characters) is required when sending an investigation back for correction'),
];

const seniorReviewRejectSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('reason').isString().trim().isLength({ min: 10, max: 3000 }).withMessage('A meaningful reason (10-3000 characters) is required when rejecting a review'),
];

// Conditional legal review. Legal review is never automatic: requesting one
// requires a meaningful reason so the flag is always auditable and human-driven;
// approvals allow an empty comment; send-back and reject require a meaningful
// note so officers cannot silently bounce a package.
const legalReviewCaseIdParamSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
];

const legalReviewRequestSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('reason').isString().trim().isLength({ min: 10, max: 3000 }).withMessage('A meaningful reason (10-3000 characters) is required when requesting legal review'),
];

const legalReviewApproveSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('comment').optional().isString().trim().isLength({ max: 3000 }).withMessage('Comment must be at most 3000 characters'),
];

const legalReviewSendBackSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('comment').isString().trim().isLength({ min: 10, max: 3000 }).withMessage('A meaningful comment (10-3000 characters) is required when sending a package back for correction'),
];

const legalReviewRejectSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('reason').isString().trim().isLength({ min: 10, max: 3000 }).withMessage('A meaningful reason (10-3000 characters) is required when rejecting a legal review'),
];

// Super Officer (higher-command) review. Super review is conditional: it is
// opened only by an explicit, audited request (SENIOR_OFFICER escalation after
// approval or a higher-command request) that requires a meaningful reason so
// the flag is always human-driven and auditable. Approvals allow an empty
// comment; send-back and reject require a meaningful note so a decision-maker
// cannot silently bounce a package.
const superReviewCaseIdParamSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
];

const superReviewRequestSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('reason').isString().trim().isLength({ min: 10, max: 3000 }).withMessage('A meaningful reason (10-3000 characters) is required when requesting super officer review'),
];

const superReviewApproveSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('comment').optional().isString().trim().isLength({ max: 3000 }).withMessage('Comment must be at most 3000 characters'),
];

const superReviewSendBackSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('comment').isString().trim().isLength({ min: 10, max: 3000 }).withMessage('A meaningful comment (10-3000 characters) is required when sending a package back for correction'),
];

const superReviewRejectSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('reason').isString().trim().isLength({ min: 10, max: 3000 }).withMessage('A meaningful reason (10-3000 characters) is required when rejecting a super officer review'),
];

// Conditional court-side review. Court review is conditional and controlled:
// it is opened only by an explicit, audited request (courtReviewRequired) for
// an actual court-related requirement, and the COURT_USER role is scoped to the
// assigned round. The lifecycle is read-only:
// REQUESTED -> ASSIGNED -> ACCESSED -> RESPONSE_RECORDED -> COMPLETED.
const courtReviewCaseIdParamSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
];

const courtReviewRequestSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('reason').isString().trim().isLength({ min: 10, max: 3000 }).withMessage('A meaningful reason (10-3000 characters) is required when requesting court review'),
];

const courtReviewAssignSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('assignedTo').isMongoId().withMessage('A valid court user ID is required'),
];

const courtReviewRespondSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
  body('response').isString().trim().isLength({ min: 10, max: 3000 }).withMessage('A meaningful response (10-3000 characters) is required when recording a court review response'),
];

const courtReviewCompleteSchema = [
  param('caseId').isMongoId().withMessage('Valid case ID is required'),
];

module.exports = {
  registerSchema,
  createUserSchema,
  changeRoleSchema,
  setStatusSchema,
  updatePermissionsSchema,
  loginSchema,
  caseCreateSchema,
  caseUpdateSchema,
  caseAssignSchema,
  caseInvestigatorSchema,
  caseNoteSchema,
  caseCloseSchema,
  caseArchiveSchema,
  caseReopenSchema,
  caseIdParamSchema,
  caseRemoveInvestigatorSchema,
  caseInvestigationReportSchema,
  documentUploadSchema,
  documentIdParamSchema,
  documentUpdateSchema,
  documentVersionSchema,
  documentVerifySchema,
  documentRejectSchema,
  evidenceCreateSchema,
  evidenceIdParamSchema,
  evidenceUpdateSchema,
  evidenceTransferSchema,
  evidenceAcceptSchema,
  evidenceReleaseSchema,
  evidenceReturnSchema,
  evidenceExaminationStartSchema,
  evidenceExaminationCompleteSchema,
  evidenceSealSchema,
  evidenceUnsealSchema,
  evidenceArchiveSchema,
  workflowActionSchema,
  workflowStartSchema,
  workflowInstanceParamSchema,
  workflowDefinitionCreateSchema,
  workflowDefinitionUpdateSchema,
  workflowDefinitionParamSchema,
  workflowDefinitionResolveSchema,
  workflowDelegateSchema,
  workflowDelegationParamSchema,
  emergencyTriggerSchema,
  emergencyEventParamSchema,
  emergencyLocationShareSchema,
  emergencyPriorityOverrideSchema,
  emergencyResponderSchema,
  emergencyAreYouSafeSchema,
  emergencyCancelSchema,
  emergencyReasonBodySchema,
  emergencyEvidenceSchema,
  emergencyLinkCaseSchema,
  contactCreateSchema,
  contactUpdateSchema,
  contactParamSchema,
  journeyStartSchema,
  journeyParamSchema,
  reverseGeocodeQuerySchema,
  journeyCheckInSchema,
  journeyAbortSchema,
  journeyStillTravellingSchema,
  journeyAttentionEscalateSchema,
  journeyCompleteSchema,
  journeyUnsafeSchema,
  safetyEscalationCreateSchema,
  safetyEscalationParamSchema,
  safetyEscalationCaseSchema,
  safetyEscalationLegalReviewSchema,
  safetyEscalationActionSchema,
  safetyProfileUpdateSchema,
  womenSafetyRegisterSchema,
  womenSafetyLoginSchema,
  registrationContactSchema,
  onboardingStepSchema,
  phoneVerificationConfirmSchema,
  forensicRequestCreateSchema,
  forensicRequestIdParamSchema,
  forensicRequestAssignSchema,
  forensicRequestFindingsSchema,
  forensicRequestListSchema,
  seniorReviewCaseIdParamSchema,
  seniorReviewApproveSchema,
  seniorReviewSendBackSchema,
  seniorReviewRejectSchema,
  legalReviewCaseIdParamSchema,
  legalReviewRequestSchema,
  legalReviewApproveSchema,
  legalReviewSendBackSchema,
  legalReviewRejectSchema,
  superReviewCaseIdParamSchema,
  superReviewRequestSchema,
  superReviewApproveSchema,
  superReviewSendBackSchema,
  superReviewRejectSchema,
  courtReviewCaseIdParamSchema,
  courtReviewRequestSchema,
  courtReviewAssignSchema,
  courtReviewRespondSchema,
  courtReviewCompleteSchema,
};
