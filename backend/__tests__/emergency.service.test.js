// Service-level security invariants for Module 9 (Women Safety & Emergency
// Response). These verify the SERVER is the only authority over identity,
// priority and responder assignment; that survivors are owner-scoped; that
// anonymous reports never leak the reporter; AI output stays advisory; status
// transitions are backend-enforced; and IDOR on contacts/journeys is blocked.

jest.mock('../src/models/EmergencyEvent', () => ({
  create: jest.fn(),
  findOne: jest.fn(),
  findById: jest.fn(),
  find: jest.fn(),
  countDocuments: jest.fn(),
}));

jest.mock('../src/models/EmergencyContact', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  updateMany: jest.fn(),
  deleteOne: jest.fn(),
}));

jest.mock('../src/models/SafeJourney', () => ({
  create: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  updateMany: jest.fn(),
  deleteOne: jest.fn(),
}));

// Counted by the responder dashboard. Mocked so "how many open escalations?"
// is answered by a real assertion instead of a real database.
jest.mock('../src/models/SafetyEscalation', () => ({
  countDocuments: jest.fn(),
  find: jest.fn(),
  findById: jest.fn(),
}));

jest.mock('../src/models/Case', () => ({
  create: jest.fn(),
}));

jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
}));

jest.mock('../src/models/Evidence', () => ({
  find: jest.fn(),
}));

jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
  logNoWait: jest.fn(),
}));

jest.mock('../src/services/case.service', () => ({
  updateCase: jest.fn(),
}));

jest.mock('../src/services/workflow.service', () => ({
  startWorkflow: jest.fn(),
  performAction: jest.fn(),
}));

jest.mock('../src/services/evidence.service', () => ({
  registerEvidence: jest.fn(),
}));

// The one existing path to a POLICE record. Mocked so "did an overdue journey
// ever reach it?" is answerable with a real assertion rather than a hope.
jest.mock('../src/services/safetyEscalation.service', () => ({
  createEscalation: jest.fn(),
}));

const mongoose = require('mongoose');
const EmergencyEvent = require('../src/models/EmergencyEvent');
const EmergencyContact = require('../src/models/EmergencyContact');
const SafeJourney = require('../src/models/SafeJourney');
const Case = require('../src/models/Case');
const SafetyEscalation = require('../src/models/SafetyEscalation');
const User = require('../src/models/User');
const auditService = require('../src/services/audit.service');
const caseService = require('../src/services/case.service');
const workflowService = require('../src/services/workflow.service');
const safetyEscalationService = require('../src/services/safetyEscalation.service');
const emergencyService = require('../src/services/emergency.service');
const {
  ROLES,
  ROLE_PERMISSIONS,
  EMERGENCY_EVENT_STATUSES,
  EMERGENCY_PRIORITIES,
  SECURITY_EVENTS,
  SAFETY_ESCALATION_STATUSES,
  SAFETY_ESCALATION_OPEN_STATUSES,
} = require('../src/utils/constants');

const req = { requestId: 'test-request' };
const RESPID_BAD = new mongoose.Types.ObjectId().toHexString();
const RESPID_GOOD = new mongoose.Types.ObjectId().toHexString();
const makeUser = (role, id = 'usr-owner') => ({ id, role, permissions: [] });
const ownerRole = (role) => makeUser(role, 'usr-owner');
const resp = (role) => makeUser(role, 'usr-resp');

// Chainable array: an array that also exposes the mongoose query builders.
const chain = (arr) => {
  Object.assign(arr, {
    sort: () => arr,
    skip: () => arr,
    limit: () => arr,
    populate: () => arr,
    select: () => arr,
  });
  return arr;
};

const makeEvent = (overrides = {}) => ({
  _id: 'evt-1',
  eventId: 'evt-uuid-1',
  type: 'SOS',
  status: 'TRIGGERED',
  priority: 'MEDIUM',
  reportedBy: { _id: 'usr-owner', name: 'Owner', email: 'o@t.local', role: ROLES.WOMEN_USER },
  description: 'Someone is following me',
  source: null,
  location: { lat: 19.05, lng: 72.87 },
  locationShared: false,
  locationSharedAt: null,
  locationStoppedAt: null,
  timerStartedAt: new Date(),
  timerExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
  timerWindowMinutes: 30,
  lastCheckInAt: null,
  expectedCheckInAt: null,
  assignedResponder: null,
  acknowledgedBy: null,
  acknowledgedAt: null,
  responderHistory: [],
  caseCreatedId: null,
  workflowInstanceId: null,
  evidenceIds: [],
  relatedJourneys: [],
  aiAdvisory: null,
  aiPriorityApplied: false,
  privacy: { locationRestricted: false },
  anonymousReport: { isAnonymous: false },
  statusHistory: [],
  overrideHistory: [],
  resolvedAt: null,
  cancelledAt: null,
  resolvedBy: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  save: jest.fn().mockResolvedValue({}),
  toObject: undefined,
  ...overrides,
});

const createdEvent = makeEvent({ reportedBy: 'usr-owner' });

describe('EmergencyService security invariants (no client-controlled identity/priority/responderId)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(makeEvent({ reportedBy: { _id: 'usr-owner' } })) });
    SafeJourney.find.mockReturnValue(chain([]));
  });

  describe('triggerEvent — identity and priority come only from the server', () => {
    beforeEach(() => {
      // No pre-existing open SOS for the guard; every test in this block
      // verifies a fresh trigger is permitted.
      EmergencyEvent.findOne.mockReturnValue(null);
    });

    test('ignores client-supplied priority and reportedBy', async () => {
      const user = ownerRole(ROLES.WOMEN_USER);
      const saved = makeEvent({ reportedBy: 'usr-owner' });
      saved.save.mockResolvedValue(saved);
      EmergencyEvent.create.mockResolvedValue(saved);
      Case.create.mockResolvedValue({ _id: 'c-1', caseNumber: 'EM1' });
      caseService.updateCase.mockResolvedValue({ _id: 'c-1' });
      workflowService.startWorkflow.mockResolvedValue({ _id: 'w-1' });
      workflowService.performAction.mockResolvedValue({ _id: 'w-1' });
      EmergencyEvent.find.mockReturnValue(chain([]));
      SafeJourney.find.mockReturnValue(chain([]));
      EmergencyEvent.countDocuments.mockResolvedValue(0);

      const out = await emergencyService.triggerEvent(
        { type: 'SOS', priority: 'CRITICAL', reportedBy: 'hacker-id', description: 'help' },
        user,
        req
      );

      const createArg = EmergencyEvent.create.mock.calls[0][0];
      expect(createArg.priority).toBe(EMERGENCY_PRIORITIES.MEDIUM);
      expect(createArg.reportedBy).toBe('usr-owner');
      expect(createArg.reportedBy).not.toBe('hacker-id');
      expect(createArg.status).toBe(EMERGENCY_EVENT_STATUSES.TRIGGERED);

      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.EMERGENCY_CREATED,
        'usr-owner',
        'EmergencyEvent',
        expect.anything(),
        expect.objectContaining({ eventId: 'evt-uuid-1', type: 'SOS' }),
        req
      );
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.SOS_TRIGGERED,
        'usr-owner',
        'EmergencyEvent',
        expect.anything(),
        expect.anything(),
        req
      );
      expect(Case.create).not.toHaveBeenCalled();
      expect(workflowService.startWorkflow).not.toHaveBeenCalled();
      expect(workflowService.performAction).not.toHaveBeenCalled();
      expect(out.caseCreatedId).toBeFalsy();
      expect(out.aiAdvisory).toBeTruthy();
    });

    test('THREAT_REPORT triggers an event but never auto-creates a case', async () => {
      const user = ownerRole(ROLES.WOMEN_USER);
      const saved = makeEvent({ reportedBy: 'usr-owner', type: 'THREAT_REPORT' });
      saved.save.mockResolvedValue(saved);
      EmergencyEvent.create.mockResolvedValue(saved);

      await emergencyService.triggerEvent({ type: 'THREAT_REPORT', description: 'threats received' }, user, req);

      expect(Case.create).not.toHaveBeenCalled();
      expect(workflowService.startWorkflow).not.toHaveBeenCalled();
    });

    test('timer window is clamped to 5-120 minutes by the server', async () => {
      const user = ownerRole(ROLES.WOMEN_USER);
      const saved = makeEvent({ reportedBy: 'usr-owner' });
      saved.save.mockResolvedValue(saved);
      EmergencyEvent.create.mockResolvedValue(saved);
      Case.create.mockResolvedValue({ _id: 'c-1', caseNumber: 'EM1' });
      caseService.updateCase.mockResolvedValue({ _id: 'c-1' });

      await emergencyService.triggerEvent({ type: 'SOS', timerWindowMinutes: 9999 }, user, req);
      expect(EmergencyEvent.create.mock.calls[0][0].timerWindowMinutes).toBe(120);

      await emergencyService.triggerEvent({ type: 'SOS', timerWindowMinutes: 1 }, user, req);
      expect(EmergencyEvent.create.mock.calls[1][0].timerWindowMinutes).toBe(5);
    });
  });

  describe('assignResponder — responderId validated against real users with responder roles', () => {
    test('rejects a user whose role is not a safety responder', async () => {
      const user = resp(ROLES.SUPER_ADMIN);
      User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue({ _id: RESPID_BAD, name: 'x', role: ROLES.COURT_USER, isActive: true }) });
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(makeEvent()) });

      await expect(emergencyService.assignResponder('evt-uuid-1', RESPID_BAD, user, req)).rejects.toMatchObject({
        statusCode: 400,
        message: 'Selected user is not an authorized safety responder.',
      });
      expect(auditService.log).not.toHaveBeenCalledWith(SECURITY_EVENTS.EMERGENCY_ASSIGNED, expect.anything(), 'EmergencyEvent', expect.anything(), expect.anything(), req);
    });

    test('assigns a valid SAFETY_RESPONDER and audits the assignment', async () => {
      const user = resp(ROLES.SUPER_ADMIN);
      User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue({ _id: RESPID_GOOD, name: 'resp', role: ROLES.SAFETY_RESPONDER, isActive: true }) });
      const ev = makeEvent({ status: 'TRIGGERED' });
      ev.save.mockResolvedValue(ev);
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev) });

      const out = await emergencyService.assignResponder('evt-uuid-1', RESPID_GOOD, user, req);

      expect(out.responder.id).toBe(RESPID_GOOD);
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.EMERGENCY_ASSIGNED,
        'usr-resp',
        'EmergencyEvent',
        'evt-1',
        expect.objectContaining({ eventId: 'evt-uuid-1', responderId: RESPID_GOOD }),
        req
      );
    });
  });

  describe('areYouSafe — owner-only, transition-capped', () => {
    test('SAFE marks the event safe and clears the timer', async () => {
      const user = ownerRole(ROLES.WOMEN_USER);
      const ev = makeEvent({ timerExpiresAt: new Date() });
      ev.save.mockResolvedValue(ev);
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev) });

      const out = await emergencyService.areYouSafe('evt-uuid-1', 'SAFE', user, req);
      expect(out.status).toBe('SAFE');
      expect(out.timer.expiresAt).toBe(null);
    });

    test('NEED_HELP escalates and audits EMERGENCY_ESCALATED', async () => {
      const user = ownerRole(ROLES.WOMEN_USER);
      const ev = makeEvent();
      ev.save.mockResolvedValue(ev);
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev) });

      const out = await emergencyService.areYouSafe('evt-uuid-1', 'NEED_HELP', user, req);
      expect(out.status).toBe('ESCALATED');
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.EMERGENCY_ESCALATED,
        'usr-owner',
        'EmergencyEvent',
        'evt-1',
        expect.objectContaining({ reason: 'are_you_safe_need_help' }),
        req
      );
    });

    test('a non-owner cannot answer the safety check', async () => {
      const evader = resp(ROLES.SAFETY_RESPONDER);
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(makeEvent()) });
      await expect(emergencyService.areYouSafe('evt-uuid-1', 'SAFE', evader, req)).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  describe('status transitions are server-enforced', () => {
    test('resolving an already-resolved event is rejected (RESOLVED has no outgoing edges)', async () => {
      const user = resp(ROLES.SUPER_ADMIN);
      const ev = makeEvent({ status: 'RESOLVED', reportedBy: { _id: 'usr-owner' } });
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev) });
      await expect(emergencyService.resolveEvent('evt-uuid-1', user, req)).rejects.toMatchObject({ statusCode: 400 });
    });
  });

  describe('private reports never leak identity to response actors', () => {
    test('an investigator reads a manifest but never the location', async () => {
      const investigator = makeUser(ROLES.INVESTIGATION_OFFICER, 'inv-id');
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(makeEvent()) });
      const out = await emergencyService.getEvent('evt-uuid-1', investigator, req);
      expect(out.eventId).toBe('evt-uuid-1');
      expect(out.location).toBe(null);
      expect(auditService.log).not.toHaveBeenCalledWith(SECURITY_EVENTS.LOCATION_ACCESSED, expect.anything(), 'EmergencyEvent', expect.anything(), expect.anything(), req);
    });

    test('anonymous event shown to a response actor keeps reporter anonymized but shared location visible', async () => {
      const responder = resp(ROLES.SAFETY_RESPONDER);
      const anon = makeEvent({ locationShared: true, anonymousReport: { isAnonymous: true }, reportedBy: { _id: 'usr-owner' } });
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(anon) });

      const out = await emergencyService.getEvent('evt-uuid-1', responder, req);
      expect(out.reportedBy).toEqual({ anonymized: true });
      expect(out.location).not.toBe(null);
    });

    test('non-owner read of a shared location is audited LOCATION_ACCESSED', async () => {
      const responder = resp(ROLES.SAFETY_RESPONDER);
      const ev = makeEvent({ locationShared: true, reportedBy: { _id: 'usr-owner' } });
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev) });

      await emergencyService.getEvent('evt-uuid-1', responder, req);
      expect(auditService.log).toHaveBeenCalledWith(SECURITY_EVENTS.LOCATION_ACCESSED, 'usr-resp', 'EmergencyEvent', 'evt-1', expect.objectContaining({ eventId: 'evt-uuid-1' }), req);
    });
  });

  describe('AI advisory stays advisory (never accusatory)', () => {
    test('high-severity signal yields CRITICAL recommendation with cautionary phrasing', () => {
      const text = emergencyService._generateAdvisoryText({ type: 'SOS', description: 'Someone tried to kidnap me', source: null });
expect(text.recommendedPriority).toBe(EMERGENCY_PRIORITIES.CRITICAL);
      expect(text.confidence).toBeGreaterThanOrEqual(0.25);
      expect(text.confidence).toBeLessThanOrEqual(0.95);
      expect(text.analysis).toMatch(/Potential indicator|Possible risk signal/i);
      expect(text.analysis).toMatch(/Requires human review/i);
      expect(text.analysis).toMatch(/advisory, not investigative/i);
      expect(text.model).toBeTruthy();
    });

    test('no strong signal → medium recommendation and human-review phrasing', () => {
      const text = emergencyService._generateAdvisoryText({ type: 'OTHER', description: 'just a note', source: null });
      expect(text.recommendedPriority).toBe(EMERGENCY_PRIORITIES.MEDIUM);
      expect(text.confidence).toBeLessThanOrEqual(0.35);
      expect(text.analysis).toMatch(/Requires human review/i);
      expect(text.analysis).toMatch(/No strong risk signals/i);
    });

    test('generateAdvisory audits AI_EMERGENCY_ANALYSIS with model and confidence', async () => {
      const user = resp(ROLES.SAFETY_RESPONDER);
      const ev = makeEvent();
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev) });
      await emergencyService.generateAdvisory('evt-uuid-1', user, req);
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.AI_EMERGENCY_ANALYSIS,
        'usr-resp',
        'EmergencyEvent',
        'evt-1',
        expect.objectContaining({ eventId: 'evt-uuid-1', model: 'EMERGENCY_ADVISORY-RULE-V1', confidence: expect.any(Number) }),
        req
      );
    });

    test('human priority override requires EMERGENCY_MANAGE and records SAFETY_OVERRIDE with aiSuggested', async () => {
      const junior = ownerRole(ROLES.WOMEN_USER);
      const ev = makeEvent({ aiAdvisory: { recommendedPriority: 'MEDIUM' } });
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev) });
      await expect(emergencyService.applyPriorityOverride('evt-uuid-1', { priority: 'HIGH', reason: 'voice note' }, junior, req)).rejects.toMatchObject({ statusCode: 403 });

      const senior = resp(ROLES.SENIOR_OFFICER);
      ev.save.mockResolvedValue(ev);
      const out = await emergencyService.applyPriorityOverride('evt-uuid-1', { priority: 'HIGH', reason: 'voice note' }, senior, req);
      expect(out.priority).toBe('HIGH');
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.SAFETY_OVERRIDE,
        'usr-resp',
        'EmergencyEvent',
        'evt-1',
        expect.objectContaining({ field: 'priority', aiSuggested: 'MEDIUM', newValue: 'HIGH' }),
        req
      );
    });
  });

  describe('safe journeys and contacts are owner-scoped (IDOR blocked)', () => {
    test('checking in on someone else\u2019s journey → 403', async () => {
      SafeJourney.findOne.mockResolvedValue(makeEvent({ journeyId: 'j-other', userId: 'other-user', status: 'ACTIVE', checkIns: [], checkInIntervalMinutes: 15 }));
      await expect(emergencyService.checkInJourney('j-other', {}, ownerRole(ROLES.WOMEN_USER), req)).rejects.toMatchObject({ statusCode: 403 });
    });

    test('updating someone else\u2019s contact → 403', async () => {
      EmergencyContact.findOne.mockResolvedValue({ contactId: 'c-other', userId: 'other-user', name: 'X' });
      await expect(emergencyService.updateContact('c-other', { email: 'hax@t.local' }, ownerRole(ROLES.WOMEN_USER), req)).rejects.toMatchObject({ statusCode: 403 });
    });

    test('removing someone else\u2019s contact → 403', async () => {
      EmergencyContact.findOne.mockResolvedValue({ contactId: 'c-other', userId: 'other-user', name: 'X' });
      await expect(emergencyService.removeContact('c-other', ownerRole(ROLES.WOMEN_USER), req)).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  describe('the survivor has no platform list; managers read the board', () => {
    test('WOMEN_USER is refused the event list outright', async () => {
      // She has no EMERGENCY_VIEW: that permission is the responder's response
      // board. Her own safety is read through /safety-profile/safety-status, a
      // single derived headline for her own records, and her own event by id.
      // No filtered list is offered, because a feed is a navigation surface
      // and it would sit one click from the responder's version of it.
      await expect(emergencyService.listEvents({}, {}, ownerRole(ROLES.WOMEN_USER), req)).rejects.toMatchObject({
        statusCode: 403,
      });
      // And the collection is never queried.
      expect(EmergencyEvent.find).not.toHaveBeenCalled();
    });

    test('SENIOR_OFFICER list is not pinned to the caller', async () => {
      EmergencyEvent.find.mockReturnValue(chain([makeEvent()]));
      EmergencyEvent.countDocuments.mockResolvedValue(1);
      const out = await emergencyService.listEvents({}, {}, resp(ROLES.SENIOR_OFFICER), req);
      expect(EmergencyEvent.countDocuments).toHaveBeenCalledWith({});
      expect(out.total).toBe(1);
    });
  });

  describe('Part 2: Safety Home + Emergency Feed data contracts', () => {
    test('an employee feed forwards status/type filters and paginates', async () => {
      EmergencyEvent.find.mockReturnValue(chain([makeEvent({ type: 'SOS', status: 'SAFE' })]));
      EmergencyEvent.countDocuments.mockResolvedValue(1);

      const out = await emergencyService.listEvents(
        { status: 'SAFE', type: 'SOS' },
        { page: 1, limit: 50 },
        makeUser(ROLES.SAFETY_RESPONDER, 'usr-resp'),
        req
      );

      expect(EmergencyEvent.find).toHaveBeenCalledWith({ status: { $in: ['SAFE'] }, type: { $in: ['SOS'] } });
      expect(EmergencyEvent.countDocuments).toHaveBeenCalledWith({ status: { $in: ['SAFE'] }, type: { $in: ['SOS'] } });
      expect(out.events).toHaveLength(1);
      expect(out.total).toBe(1);
      expect(out.pagination.page).toBe(1);
    });

    test('an empty feed is a real empty result, never a fabricated record', async () => {
      EmergencyEvent.find.mockReturnValue(chain([]));
      EmergencyEvent.countDocuments.mockResolvedValue(0);

      const out = await emergencyService.listEvents({}, {}, makeUser(ROLES.SAFETY_RESPONDER, 'usr-resp'), req);

      expect(out.events).toEqual([]);
      expect(out.total).toBe(0);
      expect(out.pagination.pages).toBe(0);
    });

    test('getEvent IDOR: WOMEN_USER cannot open another woman\u2019s event', async () => {
      // She holds no EMERGENCY_VIEW, so her lookup is scoped to her own id and
      // another woman's event is simply not selected. 404 rather than 403, so
      // the refusal does not confirm that the id is real.
      const women = makeUser(ROLES.WOMEN_USER, 'usr-women');
      EmergencyEvent.findOne.mockReturnValue({
        populate: jest.fn().mockResolvedValue(
          makeEvent({ reportedBy: { _id: 'usr-other', name: 'Other', email: 'o@t.local', role: ROLES.WOMEN_USER } })
        ),
      });

      await expect(emergencyService.getEvent('evt-uuid-1', women, req)).rejects.toMatchObject({
        statusCode: 404,
        message: 'Emergency event not found.',
      });
      expect(EmergencyEvent.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ eventId: 'evt-uuid-1', reportedBy: 'usr-women' })
      );
    });

    test('getEvent: a woman CAN still read her OWN SOS, with her own location', async () => {
      // The other half of the IDOR rule, and the reason the duplicated
      // EMERGENCY_VIEW pre-check had to go: after raising SOS she must be able to
      // see the real state of it.
      const women = makeUser(ROLES.WOMEN_USER, 'usr-women');
      EmergencyEvent.findOne.mockReturnValue({
        populate: jest.fn().mockResolvedValue(
          makeEvent({
            reportedBy: { _id: 'usr-women', name: 'Her', email: 'h@t.local', role: ROLES.WOMEN_USER },
            locationShared: true,
          })
        ),
      });

      const out = await emergencyService.getEvent('evt-uuid-1', women, req);
      expect(out).toBeTruthy();
      expect(out.eventId || out._id).toBeTruthy();
    });

    test('SAFETY_RESPONDER board feed is not pinned to the caller (authorized response board)', async () => {
      EmergencyEvent.find.mockReturnValue(chain([makeEvent({ locationShared: true })]));
      EmergencyEvent.countDocuments.mockResolvedValue(1);

      const out = await emergencyService.listEvents({}, {}, resp(ROLES.SAFETY_RESPONDER), req);

      expect(EmergencyEvent.countDocuments).toHaveBeenCalledWith({});
      expect(out.total).toBe(1);
    });

    test('patterns is responder/oversight analysis, refused to a woman', async () => {
      // Pattern analysis is an aggregate over the safety population. It is not
      // personal safety information and a woman is refused it, rather than
      // being shown a personal-sized slice of an internal analysis surface.
      await expect(emergencyService.patterns({}, makeUser(ROLES.WOMEN_USER, 'usr-women'), req)).rejects.toMatchObject({
        statusCode: 403,
      });

      EmergencyEvent.find.mockReturnValue({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }) });
      const managed = await emergencyService.patterns({}, resp(ROLES.SAFETY_RESPONDER), req);
      expect(managed.scope).toBe('managed');
    });

    test('WOMEN_USER journey summary (Safety Home card) is pinned to own id', async () => {
      SafeJourney.find.mockReturnValue(chain([]));
      SafeJourney.countDocuments.mockResolvedValue(0);

      const out = await emergencyService.listJourneys({ page: 1, limit: 10 }, makeUser(ROLES.WOMEN_USER, 'usr-women'), req);

      expect(SafeJourney.find).toHaveBeenCalledWith(expect.objectContaining({ userId: 'usr-women' }));
      expect(out.journeys).toEqual([]);
      expect(out.total).toBe(0);
    });

    test('evaluateTimers never duplicates: journeys already linked to an emergency are excluded', async () => {
      const user = ownerRole(ROLES.WOMEN_USER);
      EmergencyEvent.find.mockReturnValue(chain([]));
      const alreadyLinked = {
        _id: 'j-1',
        journeyId: 'journey-1',
        destination: 'Late',
        status: 'ACTIVE',
        nextCheckInAt: new Date(Date.now() - 60000),
        emergencyEventId: 'evt-1',
      };
      SafeJourney.find.mockImplementation((q) => chain(q && q.emergencyEventId === null ? [] : [alreadyLinked]));

      const out = await emergencyService.evaluateTimers(user, req);

      expect(EmergencyEvent.create).not.toHaveBeenCalled();
      expect(out.missedJourneys).toBe(0);
    });
  });

  describe('missed check-in evaluation creates an event and audit, but never an auto case (lazy, no background process)', () => {
    test('back-dated journey yields MISSED_CHECK_IN event + audit, and NO auto investigation case', async () => {
      const user = ownerRole(ROLES.WOMEN_USER);
      const journey = {
        _id: 'j-1',
        journeyId: 'journey-1',
        destination: 'Late',
        status: 'ACTIVE',
        nextCheckInAt: new Date(Date.now() - 60000),
        save: jest.fn().mockResolvedValue({}),
      };
      SafeJourney.find.mockReturnValue(chain([journey]));

      const missed = makeEvent({ type: 'MISSED_CHECK_IN', reportedBy: 'usr-owner' });
      missed.save.mockResolvedValue(missed);
      EmergencyEvent.create.mockResolvedValue(missed);
      Case.create.mockResolvedValue({ _id: 'c-1', caseNumber: 'EM-MISSED' });
      caseService.updateCase.mockResolvedValue({ _id: 'c-1' });
      workflowService.startWorkflow.mockResolvedValue({ _id: 'w-1' });
      workflowService.performAction.mockResolvedValue({ _id: 'w-1' });
      EmergencyEvent.find.mockReturnValue(chain([]));

      const out = await emergencyService.evaluateTimers(user, req);
      expect(out.missedJourneys).toBe(1);
      expect(EmergencyEvent.create).toHaveBeenCalledWith(expect.objectContaining({ type: 'MISSED_CHECK_IN' }));
      expect(auditService.log).toHaveBeenCalledWith(SECURITY_EVENTS.MISSED_CHECK_IN, 'usr-owner', 'SafeJourney', 'j-1', expect.objectContaining({ journeyId: 'journey-1' }), req);
      // Per the Women Safety privacy model, safety events must NEVER become
      // investigation cases automatically.
      expect(Case.create).not.toHaveBeenCalled();
      expect(caseService.updateCase).not.toHaveBeenCalled();
      expect(workflowService.startWorkflow).not.toHaveBeenCalled();
    });
  });

  describe('Part 3: SOS raising + emergency lifecycle', () => {
    describe('triggerEvent — identity, location honesty and type safety', () => {
      beforeEach(() => {
        EmergencyEvent.find.mockReturnValue(chain([]));
        SafeJourney.find.mockReturnValue(chain([]));
        EmergencyEvent.countDocuments.mockResolvedValue(0);
        // No open SOS for the span of these trigger tests.
        EmergencyEvent.findOne.mockReturnValue(null);
      });

      test('a spoofed body.userId/reportedBy still binds the SOS to the authenticated user', async () => {
        const user = ownerRole(ROLES.WOMEN_USER);
        const saved = makeEvent({ reportedBy: 'usr-owner' });
        saved.save.mockResolvedValue(saved);
        EmergencyEvent.create.mockResolvedValue(saved);

        const out = await emergencyService.triggerEvent(
          { type: 'SOS', userId: 'attacker-user-id', reportedBy: 'attacker-user-id', description: 'help' },
          user,
          req
        );

        const createArg = EmergencyEvent.create.mock.calls[0][0];
        expect(createArg.reportedBy).toBe('usr-owner');
        expect(createArg.reportedBy).not.toBe('attacker-user-id');
        expect(out.reportedBy).toBe('usr-owner');
      });

      test('malformed location never reaches storage and is never audited as shared', async () => {
        const user = ownerRole(ROLES.WOMEN_USER);
        const saved = makeEvent({ reportedBy: 'usr-owner' });
        saved.save.mockResolvedValue(saved);
        EmergencyEvent.create.mockResolvedValue(saved);

        await emergencyService.triggerEvent(
          { type: 'SOS', shareLocation: true, location: { lng: 72.87 } },
          user,
          req
        );

        const createArg = EmergencyEvent.create.mock.calls[0][0];
        expect(createArg.location).toBeUndefined();
        expect(createArg.locationShared).toBe(false);
        expect(auditService.log).not.toHaveBeenCalledWith(
          SECURITY_EVENTS.LOCATION_SHARED,
          expect.anything(),
          'EmergencyEvent',
          expect.anything(),
          expect.anything(),
          req
        );
      });

      test('auto/system event types are not user-raiseable (400, MISSED_CHECK_IN)', async () => {
        const user = ownerRole(ROLES.WOMEN_USER);
        await expect(emergencyService.triggerEvent({ type: 'MISSED_CHECK_IN' }, user, req)).rejects.toMatchObject({
          statusCode: 400,
          message: 'Invalid emergency type.',
        });
        expect(EmergencyEvent.create).not.toHaveBeenCalled();
      });

      test('audit payloads never contain raw coordinates, passwords or tokens', async () => {
        const user = ownerRole(ROLES.WOMEN_USER);
        const saved = makeEvent({
          reportedBy: 'usr-owner',
          locationShared: true,
          location: { lat: 19.05, lng: 72.87 },
        });
        saved.save.mockResolvedValue(saved);
        EmergencyEvent.create.mockResolvedValue(saved);

        await emergencyService.triggerEvent(
          {
            type: 'SOS',
            shareLocation: true,
            location: { lat: 19.05, lng: 72.87, accuracy: 12.4 },
            password: 'supersecret',
            token: 'jwt-xyz',
          },
          user,
          req
        );

        // SOS also triggers an advisory path; only audit payloads are inspected.
        expect(auditService.log.mock.calls.length).toBeGreaterThan(0);
        for (const [, , , , detail] of auditService.log.mock.calls) {
          const blob = JSON.stringify(detail);
          expect(blob).not.toMatch(/(?:lat|lng|password|secret|jwt-donotlog|token)/i);
        }
      });
    });

    describe('resolution and escalation are permission-scoped and transition-capped', () => {
      test('WOMEN_USER cannot officially resolve her own SOS (manager-only)', async () => {
        const women = ownerRole(ROLES.WOMEN_USER);
        EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(makeEvent({ reportedBy: { _id: 'usr-owner' } })) });

        await expect(emergencyService.resolveEvent('evt-uuid-1', women, req)).rejects.toMatchObject({
          statusCode: 403,
          message: 'Insufficient permissions to resolve emergencies.',
        });
        expect(auditService.log).not.toHaveBeenCalledWith(SECURITY_EVENTS.EMERGENCY_RESOLVED, expect.anything(), 'EmergencyEvent', expect.anything(), expect.anything(), req);
      });

      test('WOMEN_USER cannot assign a responder (manager-only)', async () => {
        const women = ownerRole(ROLES.WOMEN_USER);
        await expect(emergencyService.assignResponder('evt-uuid-1', RESPID_GOOD, women, req)).rejects.toMatchObject({
          statusCode: 403,
          message: 'Insufficient permissions to assign responders.',
        });
        expect(User.findById).not.toHaveBeenCalled();
      });

      test('full lifecycle: SOS → acknowledged → owner SAFE → manager RESOLVED records resolvedBy/resolvedAt + audit', async () => {
        const women = ownerRole(ROLES.WOMEN_USER);
        const responder = resp(ROLES.SAFETY_RESPONDER);
        const manager = resp(ROLES.SENIOR_OFFICER);
        const owning = { _id: 'usr-owner', name: 'Owner', email: 'o@t.local', role: ROLES.WOMEN_USER };

        const ev1 = makeEvent({ reportedBy: owning });
        ev1.save.mockResolvedValue(ev1);
        EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev1) });
        const ack = await emergencyService.acknowledgeEvent('evt-uuid-1', responder, req);
        expect(ack.status).toBe('ACKNOWLEDGED');
        expect(ack.responder).toEqual({ id: 'usr-resp', acknowledgedBy: 'usr-resp', acknowledgedAt: expect.any(Date) });

        const ev2 = makeEvent({ reportedBy: owning, status: 'ACKNOWLEDGED', assignedResponder: 'usr-resp', acknowledgedBy: 'usr-resp', acknowledgedAt: new Date(), timerExpiresAt: new Date() });
        ev2.save.mockResolvedValue(ev2);
        EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev2) });
        const safe = await emergencyService.areYouSafe('evt-uuid-1', 'SAFE', women, req);
        expect(safe.status).toBe('SAFE');
        expect(safe.timer.expiresAt).toBe(null);

        const ev3 = makeEvent({ reportedBy: owning, status: 'SAFE', timerExpiresAt: null });
        ev3.save.mockResolvedValue(ev3);
        EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev3) });
        const resolved = await emergencyService.resolveEvent('evt-uuid-1', manager, req);
        expect(resolved.status).toBe('RESOLVED');
        expect(resolved.resolvedBy).toBe('usr-resp');
        expect(resolved.resolvedAt).toBeTruthy();
        expect(auditService.log).toHaveBeenCalledWith(
          SECURITY_EVENTS.EMERGENCY_RESOLVED,
          'usr-resp',
          'EmergencyEvent',
          'evt-1',
          expect.objectContaining({ eventId: 'evt-uuid-1' }),
          req
        );
      });

      test('escalating a resolved emergency is rejected (RESOLVED has no outgoing edges)', async () => {
        const manager = resp(ROLES.SENIOR_OFFICER);
        EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(makeEvent({ status: 'RESOLVED', reportedBy: { _id: 'usr-owner' } })) });

        await expect(emergencyService.escalateEvent('evt-uuid-1', 'reopen', manager, req)).rejects.toMatchObject({ statusCode: 400 });
        expect(auditService.log).not.toHaveBeenCalledWith(SECURITY_EVENTS.EMERGENCY_ESCALATED, expect.anything(), 'EmergencyEvent', expect.anything(), expect.anything(), req);
      });
    });
  });

  describe('Part 4: Emergency contacts (CRUD, ownership, primary, privacy)', () => {
    test('WOMEN_USER creates own contact: server identity + normalized phone + single-primary + safe audit', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const created = {
        _id: 'c-1', contactId: 'contact-uuid-1', userId: 'usr-owner', name: 'Mum',
        phone: '+919876543210', relationship: 'Mother', email: 'mum@example.com',
        isPrimary: true, consentToShareInEmergency: true, isVerified: false,
        lastNotifiedAt: null, createdAt: new Date(), updatedAt: new Date(),
        toObject() { return created; },
      };
      EmergencyContact.create.mockResolvedValue(created);

      const out = await emergencyService.createContact(
        { name: '  Mum  ', phone: '+91 98765-43210', relationship: 'Mother', email: 'mum@example.com', userId: 'attacker-id', reportedBy: 'attacker-id', isPrimary: true },
        women,
        req
      );

      const createArg = EmergencyContact.create.mock.calls[0][0];
      expect(createArg.userId).toBe('usr-owner');
      expect(createArg.userId).not.toBe('attacker-id');
      expect(createArg.name).toBe('Mum');
      expect(createArg.phone).toBe('+919876543210');
      expect(createArg.relationship).toBe('Mother');
      expect(createArg.isPrimary).toBe(true);
      expect(EmergencyContact.updateMany).toHaveBeenCalledWith({ userId: 'usr-owner', isPrimary: true }, { $set: { isPrimary: false } });
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.EMERGENCY_CONTACT_ADDED,
        'usr-owner',
        'EmergencyContact',
        'c-1',
        { contactId: 'contact-uuid-1', name: 'Mum' },
        req
      );
      expect(out.userId).toBe('usr-owner');
    });

    test('invalid phone charset rejected on create → 400, nothing persisted', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      await expect(emergencyService.createContact({ name: 'X', phone: 'not-a-phone!!' }, women, req)).rejects.toMatchObject({
        statusCode: 400,
        message: 'A valid name and phone number are required.',
      });
      expect(EmergencyContact.create).not.toHaveBeenCalled();
      expect(EmergencyContact.updateMany).not.toHaveBeenCalled();
    });

    test('unrealistically short phone placeholder rejected → 400', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      await expect(emergencyService.createContact({ name: 'X', phone: '+10001' }, women, req)).rejects.toMatchObject({ statusCode: 400 });
    });

    test('role without EMERGENCY_CONTACTS_MANAGE cannot create a contact → 403', async () => {
      const lawyer = ownerRole(ROLES.LEGAL_OFFICER);
      await expect(emergencyService.createContact({ name: 'X', phone: '+919876543210' }, lawyer, req)).rejects.toMatchObject({
        statusCode: 403,
        message: 'Insufficient permissions to manage emergency contacts.',
      });
      expect(EmergencyContact.create).not.toHaveBeenCalled();
    });

    test('listContacts is pinned to the authenticated user', async () => {
      const women = makeUser(ROLES.WOMEN_USER, 'usr-women');
      EmergencyContact.find.mockReturnValue({
        sort: jest.fn().mockResolvedValue([
          { contactId: 'c-1', userId: 'usr-women', name: 'Mum', toObject: () => ({ contactId: 'c-1', userId: 'usr-women', name: 'Mum' }) },
        ]),
      });

      const out = await emergencyService.listContacts(women, req);
      expect(EmergencyContact.find).toHaveBeenCalledWith({ userId: 'usr-women' });
      expect(out).toHaveLength(1);
      expect(out[0].userId).toBe('usr-women');
      expect(EmergencyContact.find).not.toHaveBeenCalledWith({});
    });

    test('updateContact normalizes a new phone and can never change the owner', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const own = {
        _id: 'c-1', contactId: 'contact-1', userId: 'usr-owner', name: 'Mum',
        phone: '+919876543210', relationship: null, email: null, isPrimary: false,
        consentToShareInEmergency: false, isVerified: false, lastNotifiedAt: null,
        save: jest.fn().mockResolvedValue({}), toObject() { return own; },
      };
      EmergencyContact.findOne.mockResolvedValue(own);

      const out = await emergencyService.updateContact('contact-1', { phone: '  91-123-456-7890 ', userId: 'attacker-id' }, women, req);
      expect(out.phone).toBe('911234567890');
      expect(out.userId).toBe('usr-owner');
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.EMERGENCY_CONTACT_UPDATED,
        'usr-owner',
        'EmergencyContact',
        'c-1',
        expect.objectContaining({ contactId: 'contact-1' }),
        req
      );

      // second call: invalid phone on update → 400, save not reached
      EmergencyContact.findOne.mockResolvedValue(own);
      own.save = jest.fn().mockResolvedValue({});
      await expect(emergencyService.updateContact('contact-1', { phone: 'abc!!' }, women, req)).rejects.toMatchObject({
        statusCode: 400,
        message: 'A valid phone number is required.',
      });
      expect(own.save).not.toHaveBeenCalled();
    });

    test('setting a new primary demotes every other primary server-side', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const own = {
        _id: 'c-2', contactId: 'contact-2', userId: 'usr-owner', name: 'Ritu',
        phone: '+919871234567', isPrimary: false, consentToShareInEmergency: false,
        relationship: null, email: null, isVerified: false, lastNotifiedAt: null,
        save: jest.fn().mockResolvedValue({}), toObject() { return own; },
      };
      EmergencyContact.findOne.mockResolvedValue(own);

      await emergencyService.updateContact('contact-2', { isPrimary: true }, women, req);
      expect(EmergencyContact.updateMany).toHaveBeenCalledWith(
        { userId: 'usr-owner', isPrimary: true, _id: { $ne: 'c-2' } },
        { $set: { isPrimary: false } }
      );
      expect(own.isPrimary).toBe(true);
    });

    test('ownership cannot be transferred via update payload (userId spoof ignored)', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const own = {
        _id: 'c-1', contactId: 'contact-1', userId: 'usr-owner', name: 'Mum',
        phone: '+919876543210', relationship: null, email: null, isPrimary: false,
        consentToShareInEmergency: false, isVerified: false, lastNotifiedAt: null,
        save: jest.fn().mockResolvedValue({}), toObject() { return own; },
      };
      EmergencyContact.findOne.mockResolvedValue(own);

      const out = await emergencyService.updateContact('contact-1', { userId: 'someone-else' }, women, req);
      expect(out.userId).toBe('usr-owner');
      expect(own.userId).toBe('usr-owner');
      // userId is not copied onto the document
      expect(own.userId).toBe('usr-owner');
    });

    test('contact audit payloads never expose phone numbers or emails', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const created = {
        _id: 'c-1', contactId: 'contact-uuid-1', userId: 'usr-owner', name: 'Mum',
        phone: '+911111111111', email: 'mum@example.com', isPrimary: false,
        consentToShareInEmergency: true, isVerified: false, lastNotifiedAt: null,
        createdAt: new Date(), updatedAt: new Date(), toObject() { return created; },
      };
      EmergencyContact.create.mockResolvedValue(created);

      await emergencyService.createContact({ name: 'Mum', phone: '+911111111111', email: 'mum@example.com' }, women, req);

      for (const [, , , , detail] of auditService.log.mock.calls) {
        const blob = JSON.stringify(detail);
        expect(blob).not.toMatch(/phone|email|111111|@/i);
      }
    });
  });

  describe('Part 5: Safe journeys (lifecycle, location safety, privacy)', () => {
    const makeJourney = (overrides = {}) => ({
      _id: 'j-1',
      journeyId: 'journey-1',
      userId: 'usr-owner',
      status: 'ACTIVE',
      locationMode: 'LIVE_LOCATION',
      vehicleType: 'CAB_PRIVATE',
      source: { lat: 19.05, lng: 72.87, address: 'Start' },
      destination: 'Central Station',
      expectedArrivalAt: null,
      nextCheckInAt: null,
      lastCheckInAt: null,
      checkIns: [],
      checkInIntervalMinutes: 15,
      delayThresholdMinutes: 10,
      delayedAt: undefined,
      delayMinutes: undefined,
      unsafeReason: undefined,
      emergencyEventId: null,
      abortedReason: undefined,
      startedAt: new Date(),
      save: jest.fn().mockResolvedValue({}),
      toObject() {
        return {
          _id: this._id, journeyId: this.journeyId, userId: this.userId, status: this.status,
          locationMode: this.locationMode, vehicleType: this.vehicleType, source: this.source,
          destination: this.destination, checkIns: this.checkIns, nextCheckInAt: this.nextCheckInAt,
        };
      },
      ...overrides,
    });

    beforeEach(() => {
      // No journey already running, unless the test says otherwise. startJourney
      // now refuses a duplicate, so a leaked findOne result from a previous test
      // would silently turn an unrelated case into a 409.
      SafeJourney.findOne.mockResolvedValue(null);
    });

    test('startJourney requires a live starting location, stamps source.mode LIVE_LOCATION, and audits JOURNEY_STARTED', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const journey = makeJourney();
      SafeJourney.create.mockResolvedValue(journey);

      // A typed / out-of-range "starting point" can never start a journey: the
      // start must come from the device ('live'). The server rejects it.
      await expect(emergencyService.startJourney(
        {
          userId: 'attacker-id', destination: 'Central Station',
          source: { lat: 999, lng: NaN, address: 'Bad gate' },
          locationMode: 'LIVE_LOCATION', vehicleType: 'CAB_PRIVATE',
        },
        women,
        req
      )).rejects.toMatchObject({ statusCode: 400 });
      expect(SafeJourney.create).not.toHaveBeenCalled();

      const capturedAtIso = new Date().toISOString();
      const out = await emergencyService.startJourney(
        {
          userId: 'attacker-id', destination: 'Central Station',
          source: { lat: 19.05, lng: 72.87, accuracy: 12.5, capturedAt: capturedAtIso, address: 'Start' },
          destinationLocation: { lat: 19.1, lng: 72.9, accuracy: 9 },
          locationMode: 'LIVE_LOCATION', vehicleType: 'CAB_PRIVATE',
          expectedArrivalAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
          checkInIntervalMinutes: 5,
        },
        women,
        req
      );

      const createArg = SafeJourney.create.mock.calls[0][0];
      expect(createArg.userId).toBe('usr-owner');
      expect(createArg.userId).not.toBe('attacker-id');
      expect(createArg.locationMode).toBe('LIVE_LOCATION');
      expect(createArg.vehicleType).toBe('CAB_PRIVATE');
      // Live source is preserved with the server-stamped LIVE mode.
      expect(createArg.source.lat).toBe(19.05);
      expect(createArg.source.lng).toBe(72.87);
      expect(createArg.source.accuracy).toBe(12.5);
      expect(createArg.source.capturedAt).toEqual(new Date(capturedAtIso));
      expect(createArg.source.mode).toBe('LIVE_LOCATION');
      // Destination without an explicit mode and with coordinates only -> LIVE.
      expect(createArg.destinationLocation.mode).toBe('LIVE_LOCATION');
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_STARTED,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ journeyId: 'journey-1' }),
        req
      );
      expect(out.userId).toBe('usr-owner');
    });

    test('unknown vehicle type falls back to OTHER; destination mode defaults to MANUAL for typed address', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const journey = makeJourney();
      SafeJourney.create.mockResolvedValue(journey);

      await emergencyService.startJourney(
        {
          destination: 'Home',
          source: { lat: 19.05, lng: 72.87 },
          destinationLocation: { address: '221B Baker Street' },
          locationMode: 'MANUAL_LOCATION', vehicleType: 'HOVERBOARD',
        },
        women,
        req
      );
      const createArg = SafeJourney.create.mock.calls[0][0];
      // Source start is always live; a client-requested MANUAL start is ignored.
      expect(createArg.locationMode).toBe('LIVE_LOCATION');
      expect(createArg.source.mode).toBe('LIVE_LOCATION');
      // Typed destination address => MANUAL; unknown vehicle => OTHER.
      expect(createArg.destinationLocation.mode).toBe('MANUAL_LOCATION');
      expect(createArg.vehicleType).toBe('OTHER');
    });

    test('role without JOURNEY_TRACK cannot start a journey → 403', async () => {
      SafeJourney.create.mockResolvedValue(makeJourney());
      await expect(emergencyService.startJourney({}, ownerRole(ROLES.LEGAL_OFFICER), req)).rejects.toMatchObject({
        statusCode: 403,
        message: 'Insufficient permissions to start a safe journey.',
      });
      expect(SafeJourney.create).not.toHaveBeenCalled();
    });

    /* ------------------ Part 2: creation details + honesty ---------------- */

    test('expectedArrivalAt is computed on the server from the duration and the real start time', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      SafeJourney.create.mockResolvedValue(makeJourney());
      SafeJourney.findOne.mockResolvedValue(null);

      const before = Date.now();
      await emergencyService.startJourney(
        {
          source: { lat: 19.05, lng: 72.87 },
          destination: 'Home',
          vehicleType: 'PRIVATE_CAR',
          estimatedDurationMin: 45,
        },
        women,
        req
      );
      const after = Date.now();

      const arg = SafeJourney.create.mock.calls[0][0];
      // startedAt is the server clock, not a client-supplied value.
      expect(arg.startedAt.getTime()).toBeGreaterThanOrEqual(before);
      expect(arg.startedAt.getTime()).toBeLessThanOrEqual(after);
      // Arrival is exactly the duration after that start, so a device with a
      // wrong clock cannot shift the monitoring window.
      expect(arg.expectedArrivalAt.getTime() - arg.startedAt.getTime()).toBe(45 * 60 * 1000);
      expect(arg.estimatedDurationMin).toBe(45);
    });

    test('a client clock cannot dictate the arrival when a duration is given', async () => {
      SafeJourney.create.mockResolvedValue(makeJourney());
      SafeJourney.findOne.mockResolvedValue(null);

      const wrongClock = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
      await emergencyService.startJourney(
        { source: { lat: 19.05, lng: 72.87 }, estimatedDurationMin: 20, expectedArrivalAt: wrongClock },
        ownerRole(ROLES.WOMEN_USER),
        req
      );
      const arg = SafeJourney.create.mock.calls[0][0];
      expect(arg.expectedArrivalAt.getTime() - arg.startedAt.getTime()).toBe(20 * 60 * 1000);
    });

    test('a stale position cannot be presented as a live starting point', async () => {
      SafeJourney.findOne.mockResolvedValue(null);

      const stale = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      await expect(emergencyService.startJourney(
        { source: { lat: 19.05, lng: 72.87, capturedAt: stale } },
        ownerRole(ROLES.WOMEN_USER),
        req
      )).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('not current') });
      expect(SafeJourney.create).not.toHaveBeenCalled();

      const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      await expect(emergencyService.startJourney(
        { source: { lat: 19.05, lng: 72.87, capturedAt: future } },
        ownerRole(ROLES.WOMEN_USER),
        req
      )).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('device clock') });
      expect(SafeJourney.create).not.toHaveBeenCalled();
    });

    test('a second journey while one is running is refused with 409', async () => {
      SafeJourney.findOne.mockResolvedValue(makeJourney({ status: 'ACTIVE' }));

      await expect(emergencyService.startJourney(
        { source: { lat: 19.05, lng: 72.87 } },
        ownerRole(ROLES.WOMEN_USER),
        req
      )).rejects.toMatchObject({ statusCode: 409 });
      // Crucially, no second monitored journey is created.
      expect(SafeJourney.create).not.toHaveBeenCalled();

      // A finished journey does not block a new one. The mock simulates the
      // database properly: return the stored journey only when its status is
      // actually in the set the query asked for.
      const existing = makeJourney({ status: 'COMPLETED' });
      SafeJourney.findOne.mockImplementation((q) =>
        Promise.resolve(q && q.status && q.status.$in && q.status.$in.includes(existing.status) ? existing : null)
      );
      SafeJourney.create.mockResolvedValue(makeJourney());
      await emergencyService.startJourney({ source: { lat: 19.05, lng: 72.87 } }, ownerRole(ROLES.WOMEN_USER), req);
      expect(SafeJourney.create).toHaveBeenCalled();
    });

    test('vehicle number is stored for a car but ignored for walking, and route notes are kept verbatim', async () => {
      SafeJourney.findOne.mockResolvedValue(null);
      SafeJourney.create.mockResolvedValue(makeJourney());

      await emergencyService.startJourney(
        {
          source: { lat: 19.05, lng: 72.87 },
          vehicleType: 'PRIVATE_CAR',
          vehicleNumber: '  mh12 ab1234 ',
          routeDetails: '  Main highway then market road  ',
        },
        ownerRole(ROLES.WOMEN_USER),
        req
      );
      let arg = SafeJourney.create.mock.calls[0][0];
      expect(arg.vehicleNumber).toBe('MH12 AB1234');
      expect(arg.routeDetails).toBe('Main highway then market road');

      await emergencyService.startJourney(
        { source: { lat: 19.05, lng: 72.87 }, vehicleType: 'WALK', vehicleNumber: 'MH12 AB1234' },
        ownerRole(ROLES.WOMEN_USER),
        req
      );
      arg = SafeJourney.create.mock.calls[1][0];
      // A plate on a walking journey is nonsense, so it is never stored.
      expect(arg.vehicleNumber).toBeUndefined();
    });

    test('a nonsensical vehicle number is rejected rather than stored', async () => {
      SafeJourney.findOne.mockResolvedValue(null);
      await expect(emergencyService.startJourney(
        { source: { lat: 19.05, lng: 72.87 }, vehicleType: 'PRIVATE_CAR', vehicleNumber: 'not a plate!!' },
        ownerRole(ROLES.WOMEN_USER),
        req
      )).rejects.toMatchObject({ statusCode: 400 });
      expect(SafeJourney.create).not.toHaveBeenCalled();
    });

    test('journeyOptions serves vehicle labels and reports that destination search is off', () => {
      const out = emergencyService.journeyOptions();
      expect(out.vehicleTypes.map((v) => v.value)).toEqual(expect.arrayContaining(['WALK', 'PRIVATE_CAR', 'AUTO_RICKSHAW', 'METRO_RAIL']));
      // Labels are human words, not enum constants.
      expect(out.vehicleTypes.every((v) => /^[A-Za-z]/.test(v.label))).toBe(true);
      // A number is offered for a car, never for walking.
      expect(out.vehicleTypes.find((v) => v.value === 'PRIVATE_CAR').vehicleNumberApplicable).toBe(true);
      expect(out.vehicleTypes.find((v) => v.value === 'WALK').vehicleNumberApplicable).toBe(false);
      // The client is told the truth about map search rather than assuming it.
      expect(out.destinationSearch.configured).toBe(false);
    });

    test('checkInJourney stores a server-timestamped entry and drops NaN/Infinity coordinates', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const journey = makeJourney();
      SafeJourney.findOne.mockResolvedValue(journey);

      const out = await emergencyService.checkInJourney('journey-1', { lat: Infinity, lng: null, address: 'Near gate' }, women, req);

      expect(journey.checkIns).toHaveLength(1);
      expect(Object.prototype.hasOwnProperty.call(journey.checkIns[0], 'lat')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(journey.checkIns[0], 'lng')).toBe(false);
      expect(journey.checkIns[0].address).toBe('Near gate');
      expect(journey.checkIns[0].method).toBe('MANUAL');
      expect(journey.status).toBe('ON_TRACK');
      expect(journey.lastCheckInAt).toBeInstanceOf(Date);
      expect(journey.nextCheckInAt.getTime()).toBe(journey.lastCheckInAt.getTime() + 15 * 60 * 1000);
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_CHECKED_IN,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ journeyId: 'journey-1', checkInCount: 1 }),
        req
      );
      expect(out.status).toBe('ON_TRACK');
    });

    test('check-in on a concluded journey → 400, nothing recorded', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const journey = makeJourney({ status: 'COMPLETED' });
      SafeJourney.findOne.mockResolvedValue(journey);

      await expect(emergencyService.checkInJourney('journey-1', { lat: 19.1, lng: 72.9 }, women, req)).rejects.toMatchObject({ statusCode: 400 });
      expect(journey.checkIns).toHaveLength(0);
    });

    test('completeJourney records arrival, audits, and stops further location updates', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const journey = makeJourney();
      SafeJourney.findOne.mockResolvedValue(journey);

      const out = await emergencyService.completeJourney('journey-1', {}, women, req);
      expect(out.status).toBe('COMPLETED');
      expect(journey.completedAt).toBeInstanceOf(Date);
      expect(journey.nextCheckInAt).toBeNull();
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_COMPLETED,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ journeyId: 'journey-1', checkInCount: 0 }),
        req
      );

      SafeJourney.findOne.mockResolvedValue(makeJourney({ status: 'COMPLETED' }));
      await expect(emergencyService.checkInJourney('journey-1', { lat: 19.1, lng: 72.9 }, women, req)).rejects.toMatchObject({ statusCode: 400 });
      // A journey that concluded some other way is genuinely over: completing it
      // now would rewrite history, so it is refused.
      SafeJourney.findOne.mockResolvedValue(makeJourney({ status: 'ABORTED' }));
      await expect(emergencyService.completeJourney('journey-1', {}, women, req)).rejects.toMatchObject({ statusCode: 400 });
    });

    test('abortJourney records reason, audits, and blocks reuse', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const journey = makeJourney();
      SafeJourney.findOne.mockResolvedValue(journey);

      const out = await emergencyService.abortJourney('journey-1', 'Ride cancelled', women, req);
      expect(out.status).toBe('ABORTED');
      expect(journey.abortedReason).toBe('Ride cancelled');
      expect(journey.nextCheckInAt).toBeNull();
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_ABORTED,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ journeyId: 'journey-1', reason: 'Ride cancelled' }),
        req
      );

      SafeJourney.findOne.mockResolvedValue(makeJourney({ status: 'ABORTED' }));
      await expect(emergencyService.abortJourney('journey-1', 'again', women, req)).rejects.toMatchObject({ statusCode: 400 });
    });

    test('IDOR: cannot check-in, complete or abort another user\u2019s journey → 403', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const foreign = makeJourney({ _id: 'j-f', journeyId: 'journey-f', userId: 'other-user' });
      SafeJourney.findOne.mockResolvedValue(foreign);

      await expect(emergencyService.checkInJourney('journey-f', {}, women, req)).rejects.toMatchObject({ statusCode: 403, message: 'You do not have access to this journey.' });
      await expect(emergencyService.completeJourney('journey-f', {}, women, req)).rejects.toMatchObject({ statusCode: 403 });
      await expect(emergencyService.abortJourney('journey-f', 'nope', women, req)).rejects.toMatchObject({ statusCode: 403 });
    });

    test('delay marks DELAYED after ETA+threshold and NEVER auto-creates an SOS or case', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const past = new Date(Date.now() - 25 * 60 * 1000);
      const journey = makeJourney({
        status: 'ON_TRACK',
        expectedArrivalAt: past,
        nextCheckInAt: new Date(Date.now() + 60 * 1000),
        delayThresholdMinutes: 10,
      });

      const delayed = await emergencyService._evaluateJourneyDelay(journey, women, req);

      expect(delayed).toBe(true);
      expect(journey.status).toBe('DELAYED');
      expect(journey.delayMinutes).toBeGreaterThanOrEqual(15);
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_DELAYED,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ journeyId: 'journey-1', delayMinutes: expect.any(Number) }),
        req
      );
      // Being late is attention, not danger: never an SOS, never a case.
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
      expect(Case.create).not.toHaveBeenCalled();
      expect(workflowService.startWorkflow).not.toHaveBeenCalled();
    });

    test('reportUnsafe creates ONE shared emergency event per journey and never an auto case', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const journey = makeJourney({ source: { lat: 19.05, lng: 72.87, address: 'Bazar' } });
      SafeJourney.findOne.mockResolvedValue(journey);
      const threat = makeEvent({ _id: 'evt-threat', eventId: 'evt-threat-1', type: 'THREAT_REPORT', reportedBy: 'usr-owner' });
      threat.save.mockResolvedValue(threat);
      EmergencyEvent.create.mockResolvedValue(threat);

      const first = await emergencyService.reportUnsafe('journey-1', { reason: 'Someone is following me' }, women, req);
      expect(first.status).toBe('USER_FEELS_UNSAFE');
      expect(journey.emergencyEventId).toBe('evt-threat');
      expect(first.emergencyEvent && first.emergencyEvent.eventId).toBe('evt-threat-1');
      expect(EmergencyEvent.create).toHaveBeenCalledWith(expect.objectContaining({ type: 'THREAT_REPORT', source: 'SAFE_JOURNEY' }));

      const before = EmergencyEvent.create.mock.calls.length;
      const second = await emergencyService.reportUnsafe('journey-1', { reason: 'Still unsafe' }, women, req);
      expect(second.status).toBe('USER_FEELS_UNSAFE');
      expect(EmergencyEvent.create.mock.calls.length).toBe(before);
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_FEELS_UNSAFE,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ journeyId: 'journey-1' }),
        req
      );
      expect(Case.create).not.toHaveBeenCalled();
      expect(workflowService.startWorkflow).not.toHaveBeenCalled();
    });

    test('triggerEvent links only journeys owned by the user via relatedJourneys', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);
      const saved = makeEvent({ reportedBy: 'usr-owner' });
      saved.save.mockResolvedValue(saved);
      EmergencyEvent.create.mockResolvedValue(saved);
      SafeJourney.find.mockReturnValue({ select: jest.fn().mockResolvedValue([{ _id: 'owned-j-1' }]) });
      EmergencyEvent.findOne.mockReturnValue(null);

      await emergencyService.triggerEvent({ type: 'SOS', relatedJourneys: ['journey-1', 'someone-elses-journey'] }, women, req);
      const createArg = EmergencyEvent.create.mock.calls[0][0];
      expect(createArg.relatedJourneys).toEqual(['owned-j-1']);
      expect(SafeJourney.find).toHaveBeenCalledWith({ userId: 'usr-owner', journeyId: { $in: ['journey-1', 'someone-elses-journey'] } });

      // No owned journeys → no link at all.
      SafeJourney.find.mockReturnValue({ select: jest.fn().mockResolvedValue([]) });
      await emergencyService.triggerEvent({ type: 'SOS', relatedJourneys: ['journey-foreign'] }, women, req);
      expect(EmergencyEvent.create.mock.calls[1][0].relatedJourneys).toBeUndefined();
    });
  });

  /* ------------------------------------------------------------------ *
   * Part 3: check-in & feel-unsafe
   * ------------------------------------------------------------------ */
  describe('Part 3: check-in, feel-unsafe and the responder view', () => {
    const women = () => ownerRole(ROLES.WOMEN_USER);

    const liveJourney = (overrides = {}) => ({
      _id: 'j-1',
      journeyId: 'journey-1',
      userId: 'usr-owner',
      status: 'ACTIVE',
      locationMode: 'LIVE_LOCATION',
      // The journey START, deliberately a different place from where she is now.
      source: { lat: 19.05, lng: 72.87, mode: 'LIVE_LOCATION', address: 'Start' },
      destination: 'Andheri station',
      vehicleType: 'PRIVATE_CAR',
      vehicleNumber: 'MH12 AB1234',
      expectedArrivalAt: new Date(Date.now() + 45 * 60 * 1000),
      startedAt: new Date(),
      checkInIntervalMinutes: 15,
      checkIns: [],
      emergencyEventId: null,
      unsafeReason: undefined,
      unsafeReasonCategory: undefined,
      unsafeDetails: undefined,
      delayedAt: undefined,
      delayMinutes: undefined,
      lastCheckInAt: null,
      nextCheckInAt: null,
      save: jest.fn().mockResolvedValue({}),
      toObject() {
        return { ...this, save: undefined };
      },
      ...overrides,
    });

    beforeEach(() => {
      jest.clearAllMocks();
      SafeJourney.findOne.mockResolvedValue(null);
    });

    /* ------------------------- 🟢 I'm safe ------------------------- */

    test('a check-in records the fix quality and the device capture time', async () => {
      const journey = liveJourney();
      SafeJourney.findOne.mockResolvedValue(journey);
      const capturedAt = new Date(Date.now() - 20 * 1000).toISOString();

      const out = await emergencyService.checkInJourney(
        'journey-1',
        { lat: 19.12, lng: 72.95, accuracy: 14.2, capturedAt },
        women(),
        req
      );

      const entry = journey.checkIns[0];
      expect(entry.lat).toBe(19.12);
      expect(entry.accuracy).toBe(14.2);
      expect(entry.capturedAt).toEqual(new Date(capturedAt));
      // `at` is the server's accept time, distinct from the device capture time.
      expect(entry.at).toBeInstanceOf(Date);
      expect(out.status).toBe('ON_TRACK');
    });

    test('a check-in never fabricates a position when none is supplied', async () => {
      const journey = liveJourney();
      SafeJourney.findOne.mockResolvedValue(journey);

      await emergencyService.checkInJourney('journey-1', {}, women(), req);

      const entry = journey.checkIns[0];
      expect(entry.lat).toBeUndefined();
      expect(entry.lng).toBeUndefined();
      expect(entry.accuracy).toBeUndefined();
    });

    test("a check-in does not overwrite the journey's starting point", async () => {
      const journey = liveJourney();
      SafeJourney.findOne.mockResolvedValue(journey);
      await emergencyService.checkInJourney('journey-1', { lat: 19.12, lng: 72.95 }, women(), req);
      // The origin is an audit record of where the trip set off.
      expect(journey.source.lat).toBe(19.05);
    });

    test('a check-in creates no emergency event and audits JOURNEY_CHECKED_IN', async () => {
      SafeJourney.findOne.mockResolvedValue(liveJourney());
      await emergencyService.checkInJourney('journey-1', { lat: 19.1, lng: 72.9 }, women(), req);
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_CHECKED_IN,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ journeyId: 'journey-1', checkInCount: 1 }),
        req
      );
    });

    test('out-of-range and non-finite check-in coordinates are dropped, never stored', async () => {
      const journey = liveJourney();
      SafeJourney.findOne.mockResolvedValue(journey);
      await emergencyService.checkInJourney(
        'journey-1',
        { lat: 999, lng: Infinity, accuracy: -5 },
        women(),
        req
      );
      const entry = journey.checkIns[0];
      expect(entry.lat).toBeUndefined();
      expect(entry.lng).toBeUndefined();
      expect(entry.accuracy).toBeUndefined();
    });

    /* ---------------------- 🟠 I feel unsafe ----------------------- */

    test('the alert carries her CURRENT position, not the journey origin', async () => {
      const journey = liveJourney();
      SafeJourney.findOne.mockResolvedValue(journey);
      const saved = makeEvent({ type: 'THREAT_REPORT' });
      EmergencyEvent.create.mockResolvedValue(saved);

      await emergencyService.reportUnsafe(
        'journey-1',
        {
          reasonCategory: 'FOLLOWED',
          details: 'a man keeps following me',
          lat: 19.2,
          lng: 73.0,
          accuracy: 8,
          capturedAt: new Date().toISOString(),
        },
        women(),
        req
      );

      const arg = EmergencyEvent.create.mock.calls[0][0];
      // 19.2/73.0 is where she is now. 19.05/72.87 is where she set off, and
      // sending that to a responder would be actively dangerous.
      expect(arg.location).toEqual(expect.objectContaining({ lat: 19.2, lng: 73.0, accuracy: 8 }));
      expect(arg.location.lat).not.toBe(19.05);
      expect(arg.source).toBe('SAFE_JOURNEY');
      expect(arg.priority).toBe('HIGH');
      expect(journey.unsafeReasonCategory).toBe('FOLLOWED');
      expect(journey.unsafeDetails).toBe('a man keeps following me');
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_FEELS_UNSAFE,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ reasonCategory: 'FOLLOWED', locationProvenance: 'live', locationShared: true }),
        req
      );
      // Location disclosure is audited in its own right.
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.LOCATION_SHARED,
        'usr-owner',
        'EmergencyEvent',
        'evt-1',
        expect.objectContaining({ locationProvenance: 'live', via: 'feel_unsafe' }),
        req
      );
    });

    test('with no live fix it falls back to the last check-in, labelled as last known', async () => {
      const journey = liveJourney({ checkIns: [{ at: new Date(), lat: 19.15, lng: 72.97, accuracy: 20, method: 'MANUAL' }] });
      SafeJourney.findOne.mockResolvedValue(journey);
      EmergencyEvent.create.mockResolvedValue(makeEvent({ type: 'THREAT_REPORT' }));

      await emergencyService.reportUnsafe('journey-1', { reasonCategory: 'DANGEROUS_ENVIRONMENT' }, women(), req);

      const arg = EmergencyEvent.create.mock.calls[0][0];
      expect(arg.location).toEqual(expect.objectContaining({ lat: 19.15, lng: 72.97 }));
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_FEELS_UNSAFE,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ locationProvenance: 'last_check_in' }),
        req
      );
    });

    test('with no live fix and no check-in, the alert carries NO location at all', async () => {
      // The journey has a start position, and it is deliberately NOT used as a
      // fallback: a stale origin presented as her current position is worse
      // than admitting we do not know where she is.
      const journey = liveJourney();
      SafeJourney.findOne.mockResolvedValue(journey);
      EmergencyEvent.create.mockResolvedValue(makeEvent({ type: 'THREAT_REPORT' }));

      await emergencyService.reportUnsafe('journey-1', { reasonCategory: 'RECEIVED_THREATS' }, women(), req);

      const arg = EmergencyEvent.create.mock.calls[0][0];
      expect(arg.location).toBeUndefined();
      expect(arg.locationShared).toBe(false);
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_FEELS_UNSAFE,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ locationProvenance: 'none', locationShared: false }),
        req
      );
      // Withholding a location means no disclosure is claimed.
      expect(auditService.log).not.toHaveBeenCalledWith(
        SECURITY_EVENTS.LOCATION_SHARED,
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything()
      );
    });

    test('invalid supplied coordinates are ignored rather than stored', async () => {
      const journey = liveJourney();
      SafeJourney.findOne.mockResolvedValue(journey);
      EmergencyEvent.create.mockResolvedValue(makeEvent({ type: 'THREAT_REPORT' }));

      await emergencyService.reportUnsafe(
        'journey-1',
        { reasonCategory: 'FOLLOWED', lat: 999, lng: NaN },
        women(),
        req
      );
      expect(EmergencyEvent.create.mock.calls[0][0].location).toBeUndefined();
    });

    test('pressing unsafe twice reuses ONE event but refreshes a newer position', async () => {
      const first = makeEvent({ eventId: 'evt-first', type: 'THREAT_REPORT' });
      EmergencyEvent.create.mockResolvedValue(first);

      const journey = liveJourney();
      SafeJourney.findOne.mockResolvedValue(journey);
      await emergencyService.reportUnsafe(
        'journey-1',
        { reasonCategory: 'FOLLOWED', lat: 19.2, lng: 73.0, capturedAt: new Date().toISOString() },
        women(),
        req
      );
      expect(EmergencyEvent.create).toHaveBeenCalledTimes(1);
      expect(journey.emergencyEventId).toBe('evt-1');
      const raisedAt = journey.unsafeAt;
      expect(raisedAt).toBeInstanceOf(Date);

      // She moves and presses again. No second event, but the position is
      // refreshed so a responder is not left with the stale one.
      first._id = 'evt-1';
      EmergencyEvent.findById = jest.fn().mockResolvedValue(first);
      await emergencyService.reportUnsafe(
        'journey-1',
        { reasonCategory: 'FOLLOWED', lat: 19.3, lng: 73.1, capturedAt: new Date().toISOString() },
        women(),
        req
      );

      expect(EmergencyEvent.create).toHaveBeenCalledTimes(1);
      expect(first.location).toEqual(expect.objectContaining({ lat: 19.3, lng: 73.1 }));
      expect(first.save).toHaveBeenCalled();
      // The alert is the same one, raised at the same moment.
      expect(journey.unsafeAt).toEqual(raisedAt);
      // A reused event is still named in the audit trail, never left null.
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_FEELS_UNSAFE,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ emergencyEventId: 'evt-first' }),
        req
      );
    });

    test('a fix timestamped hours ago is discarded, not passed off as current', async () => {
      const journey = liveJourney({
        checkIns: [{ at: new Date(), lat: 19.15, lng: 72.97, accuracy: 20, method: 'MANUAL' }],
      });
      SafeJourney.findOne.mockResolvedValue(journey);
      EmergencyEvent.create.mockResolvedValue(makeEvent({ type: 'THREAT_REPORT' }));

      await emergencyService.reportUnsafe(
        'journey-1',
        {
          reasonCategory: 'FOLLOWED',
          lat: 19.9,
          lng: 74.9,
          capturedAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
        },
        women(),
        req
      );

      // The stale fix is not used. The last genuine check-in is used instead,
      // and the refusal is on the record.
      const arg = EmergencyEvent.create.mock.calls[0][0];
      expect(arg.location.lat).toBe(19.15);
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_FEELS_UNSAFE,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ locationProvenance: 'last_check_in', staleFixDiscarded: true }),
        req
      );
    });

    test('a future-dated fix is also refused', async () => {
      SafeJourney.findOne.mockResolvedValue(liveJourney());
      EmergencyEvent.create.mockResolvedValue(makeEvent({ type: 'THREAT_REPORT' }));

      await emergencyService.reportUnsafe(
        'journey-1',
        {
          reasonCategory: 'FOLLOWED',
          lat: 19.9,
          lng: 74.9,
          capturedAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
        },
        women(),
        req
      );
      expect(EmergencyEvent.create.mock.calls[0][0].location).toBeUndefined();
    });

    test('a fix with no timestamp is kept, because arrival time is evidence enough', async () => {
      SafeJourney.findOne.mockResolvedValue(liveJourney());
      EmergencyEvent.create.mockResolvedValue(makeEvent({ type: 'THREAT_REPORT' }));

      await emergencyService.reportUnsafe('journey-1', { reasonCategory: 'FOLLOWED', lat: 19.2, lng: 73.0 }, women(), req);

      // Losing a real position because a client did not stamp it would be worse
      // than accepting it, but the uncertainty is recorded.
      const arg = EmergencyEvent.create.mock.calls[0][0];
      expect(arg.location).toEqual(expect.objectContaining({ lat: 19.2, lng: 73.0 }));
      expect(arg.location.capturedAt).toBeInstanceOf(Date);
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_FEELS_UNSAFE,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ locationProvenance: 'live_untimed' }),
        req
      );
    });

    test('the event description carries the reason and the details', async () => {
      SafeJourney.findOne.mockResolvedValue(liveJourney());
      EmergencyEvent.create.mockResolvedValue(makeEvent({ type: 'THREAT_REPORT' }));

      await emergencyService.reportUnsafe(
        'journey-1',
        { reasonCategory: 'DRIVER_BEHAVIOR', reason: 'short summary', details: 'the full account she typed' },
        women(),
        req
      );
      const desc = EmergencyEvent.create.mock.calls[0][0].description;
      expect(desc).toContain('driver behavior');
      expect(desc).toContain('short summary');
      expect(desc).toContain('the full account she typed');
    });

    test('an unsafe report creates no investigation case', async () => {
      SafeJourney.findOne.mockResolvedValue(liveJourney());
      EmergencyEvent.create.mockResolvedValue(makeEvent({ type: 'THREAT_REPORT' }));
      await emergencyService.reportUnsafe('journey-1', { reasonCategory: 'FOLLOWED' }, women(), req);
      expect(Case.create).not.toHaveBeenCalled();
    });

    /* ---------------------------- 🔴 SOS ---------------------------- */

    test('a second open SOS is refused and nothing is created', async () => {
      EmergencyEvent.findOne.mockResolvedValue(makeEvent({ type: 'SOS', status: 'TRIGGERED' }));
      await expect(emergencyService.triggerEvent({ type: 'SOS' }, women(), req)).rejects.toMatchObject({ statusCode: 409 });
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
    });

    test('SOS from a journey links only a journey the caller owns', async () => {
      EmergencyEvent.findOne.mockResolvedValue(null);
      SafeJourney.find.mockReturnValue({ select: jest.fn().mockResolvedValue([{ _id: 'owned-j' }]) });
      const created = makeEvent({ type: 'SOS' });
      created.statusHistory = [];
      EmergencyEvent.create.mockResolvedValue(created);

      await emergencyService.triggerEvent(
        { type: 'SOS', relatedJourneys: ['journey-1', 'victim-journey'] },
        women(),
        req
      );
      const arg = EmergencyEvent.create.mock.calls[0][0];
      expect(arg.relatedJourneys).toEqual(['owned-j']);
      // The lookup is always constrained by the authenticated user, never by a
      // client-supplied owner.
      expect(SafeJourney.find).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'usr-owner' })
      );
    });

    /* -------------------------- security --------------------------- */

    test('another woman cannot check in, report unsafe, or complete a journey she does not own', async () => {
      const other = ownerRole(ROLES.WOMEN_USER);
      other.id = 'usr-other';
      SafeJourney.findOne.mockResolvedValue(liveJourney({ userId: 'usr-owner' }));

      for (const call of [
        () => emergencyService.checkInJourney('journey-1', { lat: 1, lng: 1 }, other, req),
        () => emergencyService.reportUnsafe('journey-1', { reasonCategory: 'FOLLOWED' }, other, req),
        () => emergencyService.completeJourney('journey-1', {}, other, req),
        () => emergencyService.abortJourney('journey-1', 'x', other, req),
      ]) {
        await expect(call()).rejects.toMatchObject({ statusCode: 403, message: 'You do not have access to this journey.' });
      }
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
    });

    test('a client cannot redirect an alert by claiming another userId or journey', async () => {
      const journey = liveJourney();
      SafeJourney.findOne.mockResolvedValue(journey);
      EmergencyEvent.create.mockResolvedValue(makeEvent({ type: 'THREAT_REPORT' }));

      await emergencyService.reportUnsafe(
        'journey-1',
        {
          userId: 'usr-victim',
          journeyId: 'journey-victim',
          eventId: 'evt-victim',
          reportedBy: 'usr-victim',
          reasonCategory: 'FOLLOWED',
        },
        women(),
        req
      );

      // The alert is recorded against the AUTHENTICATED user, and the journey
      // that was actually looked up, regardless of what the body claimed.
      expect(EmergencyEvent.create.mock.calls[0][0].reportedBy).toBe('usr-owner');
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_FEELS_UNSAFE,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ journeyId: 'journey-1' }),
        req
      );
    });

    test('a concluded journey cannot be checked in or reported unsafe', async () => {
      for (const status of ['COMPLETED', 'ABORTED', 'MISSED_CHECK_IN']) {
        SafeJourney.findOne.mockResolvedValue(liveJourney({ status }));
        await expect(emergencyService.checkInJourney('journey-1', {}, women(), req)).rejects.toMatchObject({ statusCode: 400 });
        await expect(emergencyService.reportUnsafe('journey-1', {}, women(), req)).rejects.toMatchObject({ statusCode: 400 });
      }
    });

    test('running late never downgrades a journey she reported unsafe on', async () => {
      // Overdue arrival plus an overdue check-in: the background sweepers run on
      // every journey load, and must leave the safety state alone.
      const journey = liveJourney({
        status: 'USER_FEELS_UNSAFE',
        emergencyEventId: 'evt-1',
        unsafeReasonCategory: 'FOLLOWED',
        delayedAt: undefined,
        delayMinutes: undefined,
        expectedArrivalAt: new Date(Date.now() - 60 * 60 * 1000),
        nextCheckInAt: new Date(Date.now() - 60 * 60 * 1000),
      });
      await emergencyService._evaluateJourneyDelay(journey, women(), req);
      expect(journey.status).toBe('USER_FEELS_UNSAFE');
      expect(journey.delayedAt).toBeUndefined();
    });

    test('an SOS after an unsafe report is its own real SOS event', async () => {
      // She presses unsafe, then presses SOS because she is now in danger. The
      // unsafe alert must not absorb or downgrade the SOS.
      EmergencyEvent.findOne.mockResolvedValue(null);
      SafeJourney.find.mockReturnValue({ select: jest.fn().mockResolvedValue([{ _id: 'j-1' }]) });
      EmergencyEvent.create.mockResolvedValue(makeEvent({ type: 'SOS', eventId: 'sos-1' }));

      await emergencyService.triggerEvent({ type: 'SOS', relatedJourneys: ['journey-1'] }, women(), req);

      const arg = EmergencyEvent.create.mock.calls[0][0];
      expect(arg.type).toBe('SOS');
      expect(arg.status).toBe('TRIGGERED');
      // Linked to the same journey, so responders see the destination and
      // vehicle alongside the emergency.
      expect(arg.relatedJourneys).toEqual(['j-1']);
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.SOS_TRIGGERED,
        'usr-owner',
        'EmergencyEvent',
        'evt-1',
        expect.objectContaining({ type: 'SOS' }),
        req
      );
    });

    test('a role without JOURNEY_TRACK cannot report unsafe', async () => {
      await expect(
        emergencyService.reportUnsafe('journey-1', { reasonCategory: 'FOLLOWED' }, ownerRole(ROLES.LEGAL_OFFICER), req)
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
    });

    /* ------------------- responder sees the facts ------------------ */

    test('a responder summary carries vehicle, reason and ETA for an authorized viewer', async () => {
      const event = makeEvent({
        type: 'THREAT_REPORT',
        locationShared: true,
        relatedJourneys: ['j-1'],
        reportedBy: { _id: 'usr-owner', name: 'Asha', email: 'a@t.local', role: ROLES.WOMEN_USER },
      });
      EmergencyEvent.find.mockReturnValue(chain([event]));
      EmergencyEvent.countDocuments.mockResolvedValue(1);

      const journeyDoc = liveJourney({
        status: 'USER_FEELS_UNSAFE',
        unsafeReason: 'a man is following me',
        unsafeReasonCategory: 'FOLLOWED',
        unsafeDetails: 'he was waiting outside',
        checkIns: [{ at: new Date(), lat: 19.2, lng: 73.0, accuracy: 11, method: 'MANUAL' }],
      });
      SafeJourney.find.mockReturnValue(chain([journeyDoc]));

      const out = await emergencyService.listEvents({}, { page: 1, limit: 20 }, resp(ROLES.SAFETY_RESPONDER), req);
      const j = out.events[0].journeys[0];

      expect(j.vehicleType).toBe('PRIVATE_CAR');
      expect(j.vehicleNumber).toBe('MH12 AB1234');
      expect(j.destination).toBe('Andheri station');
      expect(j.unsafeReasonCategory).toBe('FOLLOWED');
      expect(j.unsafeReason).toBe('a man is following me');
      expect(j.unsafeDetails).toBe('he was waiting outside');
      expect(j.expectedArrivalAt).toBeTruthy();
      expect(j.lastLocation).toEqual(expect.objectContaining({ lat: 19.2, lng: 73.0, accuracy: 11 }));
      expect(j.checkInCount).toBe(1);
      // The woman is identified so a responder knows who she is helping.
      expect(out.events[0].reportedBy.name).toBe('Asha');
      // Still no identity leak from the journey side.
      expect(j.userId).toBeUndefined();
      expect(j.checkIns).toBeUndefined();
    });

    test('an unauthorized viewer does not receive the vehicle registration number', async () => {
      const event = makeEvent({ type: 'THREAT_REPORT', locationShared: false, relatedJourneys: ['j-1'] });
      EmergencyEvent.find.mockReturnValue(chain([event]));
      EmergencyEvent.countDocuments.mockResolvedValue(1);
      // A real recorded check-in, so the withholding below is proven rather
      // than trivially true because there was no position to leak.
      SafeJourney.find.mockReturnValue(chain([liveJourney({
        vehicleNumber: 'MH12 AB1234',
        checkIns: [{ at: new Date(), lat: 19.2, lng: 73.0, accuracy: 11, method: 'MANUAL' }],
      })]));

      // A role with EMERGENCY_VIEW but not EMERGENCY_MANAGE, and not assigned.
      const viewer = resp(ROLES.AUDITOR);
      const out = await emergencyService.listEvents({}, { page: 1, limit: 20 }, viewer, req);
      const j = out.events[0].journeys[0];

      // The plate is treated exactly like the location: withheld.
      expect(j.vehicleNumber).toBeNull();
      // And so is her last known position. Being allowed to read the event is
      // not permission to see where she is.
      expect(j.lastLocation).toBeNull();
      // Non-sensitive operational facts are still available to an auditor.
      expect(j.vehicleType).toBe('PRIVATE_CAR');
    });

    test('a responder assigned to the alert DOES receive her last known position', async () => {
      const responderId = new mongoose.Types.ObjectId().toHexString();
      const event = makeEvent({
        type: 'THREAT_REPORT',
        locationShared: true,
        relatedJourneys: ['j-1'],
        assignedResponder: responderId,
      });
      EmergencyEvent.find.mockReturnValue(chain([event]));
      EmergencyEvent.countDocuments.mockResolvedValue(1);
      SafeJourney.find.mockReturnValue(chain([liveJourney({
        checkIns: [{ at: new Date(), lat: 19.2, lng: 73.0, accuracy: 11, method: 'MANUAL' }],
      })]));

      const out = await emergencyService.listEvents(
        {},
        { page: 1, limit: 20 },
        resp(ROLES.SAFETY_RESPONDER, responderId),
        req
      );
      const j = out.events[0].journeys[0];
      expect(j.lastLocation).toEqual(expect.objectContaining({ lat: 19.2, lng: 73.0 }));
      expect(j.vehicleNumber).toBe('MH12 AB1234');
    });
  });

  /* ------------------------------------------------------------------ *
   * Part 4: expected arrival, delay detection, attention signal
   *
   * The whole block runs on a controlled clock. "7:20 PM + 20 minutes" must
   * mean the same thing every time it is run, so nothing here depends on the
   * wall clock.
   * ------------------------------------------------------------------ */
  describe('Part 4: expected arrival, overdue attention and the responder queue', () => {
    const START = new Date('2026-03-04T19:20:00.000Z'); // 7:20 PM
    const ARRIVAL = new Date('2026-03-04T19:40:00.000Z'); // 7:40 PM
    const GRACE_MIN = 5; // 7:45 PM is the higher-attention moment

    const at = (iso) => {
      jest.setSystemTime(new Date(iso));
    };

    // A 20-minute journey started at 7:20 PM, so expected arrival is 7:40 PM,
    // with a 5-minute grace period. Exactly the worked example.
    const journey = (overrides = {}) => ({
      _id: 'j-1',
      journeyId: 'journey-1',
      // A raw id, as `findOne` returns it. The responder queue populates it
      // separately, which is what `queueOne` below does.
      userId: 'usr-owner',
      status: 'ACTIVE',
      locationMode: 'LIVE_LOCATION',
      source: { lat: 19.05, lng: 72.87 },
      destination: 'Andheri station',
      vehicleType: 'PRIVATE_CAR',
      vehicleNumber: 'MH12 AB1234',
      routeDetails: 'Main road -> market road',
      startedAt: START,
      expectedArrivalAt: ARRIVAL,
      estimatedDurationMin: 20,
      delayThresholdMinutes: GRACE_MIN,
      overdueAt: undefined,
      delayedAt: undefined,
      delayMinutes: undefined,
      checkInIntervalMinutes: 15,
      lastCheckInAt: null,
      nextCheckInAt: new Date(START.getTime() + 15 * 60 * 1000),
      checkIns: [],
      emergencyEventId: null,
      unsafeReason: undefined,
      unsafeReasonCategory: undefined,
      unsafeDetails: undefined,
      unsafeAt: undefined,
      attentionAcknowledgedAt: undefined,
      attentionAcknowledgedBy: undefined,
      attentionEscalatedAt: undefined,
      attentionEscalatedBy: undefined,
      attentionNote: undefined,
      save: jest.fn().mockResolvedValue({}),
      toObject() {
        const { save, toObject, ...rest } = this;
        return { ...rest };
      },
      ...overrides,
    });

    const women = () => ownerRole(ROLES.WOMEN_USER);
    const responder = () => resp(ROLES.SAFETY_RESPONDER);

    beforeEach(() => {
      jest.clearAllMocks();
      jest.useFakeTimers();
      at(START);
      SafeJourney.findOne.mockResolvedValue(null);
      SafeJourney.countDocuments.mockResolvedValue(0);
      EmergencyEvent.find.mockReturnValue(chain([]));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    /* -------------------- 1. expected journey ---------------------- */

    test('a 20-minute journey started at 7:20 PM expects arrival at 7:40 PM, from the server clock', async () => {
      SafeJourney.create.mockResolvedValue(journey());

      const out = await emergencyService.startJourney(
        {
          destination: 'Andheri station',
          estimatedDurationMin: 20,
          source: { lat: 19.05, lng: 72.87 },
        },
        women(),
        req
      );

      const arg = SafeJourney.create.mock.calls[0][0];
      expect(arg.startedAt).toEqual(START);
      expect(arg.expectedArrivalAt).toEqual(ARRIVAL);
      expect(arg.estimatedDurationMin).toBe(20);
      // The grace period is stored per journey, not hardcoded at read time.
      expect(arg.delayThresholdMinutes).toBe(10);
      expect(out.expectedArrivalAt).toEqual(ARRIVAL);
    });

    test('at 7:39 PM the journey is ON TIME and still simply ACTIVE', async () => {
      at('2026-03-04T19:39:00.000Z');
      const j = journey();

      const attention = emergencyService._journeyAttention(j, new Date());

      expect(attention.attentionLevel).toBe('ON_TIME');
      expect(attention.isOverdue).toBe(false);
      expect(attention.attentionReason).toBeNull();
      // The grace deadline is announced in advance, not applied silently.
      expect(attention.graceEndsAt).toEqual(new Date('2026-03-04T19:45:00.000Z'));
      expect(j.status).toBe('ACTIVE');
    });

    test('at exactly 7:40 PM it is not yet overdue', async () => {
      at('2026-03-04T19:40:00.000Z');
      const j = journey();
      const attention = emergencyService._journeyAttention(j, new Date());
      expect(attention.isOverdue).toBe(false);
      expect(attention.attentionLevel).toBe('ON_TIME');
    });

    /* ------------------- 2. overdue = attention -------------------- */

    test('at 7:41 PM it is OVERDUE with the plain reason, and is still not an emergency', async () => {
      at('2026-03-04T19:41:00.000Z');
      const j = journey();

      const attention = emergencyService._journeyAttention(j, new Date());

      expect(attention.attentionLevel).toBe('OVERDUE');
      expect(attention.isOverdue).toBe(true);
      expect(attention.overdueMinutes).toBe(1);
      expect(attention.attentionReason).toBe('Expected arrival time has passed.');
      // OVERDUE ≠ EMERGENCY: the status is untouched and nothing was raised.
      expect(j.status).toBe('ACTIVE');
      expect(j.emergencyEventId).toBeNull();
      // The reason never implies danger, crime or a dispatch.
      expect(attention.attentionReason).not.toMatch(/danger|unsafe|crime|police|emergency/i);
    });

    test('going overdue records attention and an audit line, and creates no emergency, case or notification', async () => {
      at('2026-03-04T19:41:00.000Z');
      const j = journey();
      SafeJourney.findOne.mockResolvedValue(j);

      const changed = await emergencyService._evaluateJourneyDelay(j, women(), req);

      expect(changed).toBe(true);
      expect(j.overdueAt).toBeInstanceOf(Date);
      // The journey status is still ACTIVE: overdue is attention, not a state
      // change of consequence.
      expect(j.status).toBe('ACTIVE');
      expect(j.delayedAt).toBeUndefined();
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
      expect(Case.create).not.toHaveBeenCalled();
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_OVERDUE,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({
          attentionLevel: 'OVERDUE',
          graceMinutes: GRACE_MIN,
          emergencyCreated: false,
          notificationSent: false,
        }),
        req
      );
      // Nothing emergency-shaped is written at all.
      expect(auditService.log).not.toHaveBeenCalledWith(
        SECURITY_EVENTS.EMERGENCY_CREATED,
        expect.anything(), expect.anything(), expect.anything(), expect.anything(), expect.anything()
      );
      expect(auditService.log).not.toHaveBeenCalledWith(
        SECURITY_EVENTS.POLICE_ESCALATION_CREATED,
        expect.anything(), expect.anything(), expect.anything(), expect.anything(), expect.anything()
      );
    });

    test('overdue is recorded once, not on every evaluation', async () => {
      at('2026-03-04T19:41:00.000Z');
      const j = journey();
      await emergencyService._evaluateJourneyDelay(j, women(), req);
      const firstOverdueAt = j.overdueAt;
      auditService.log.mockClear();

      await emergencyService._evaluateJourneyDelay(j, women(), req);

      expect(j.overdueAt).toEqual(firstOverdueAt);
      expect(auditService.log).not.toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_OVERDUE,
        expect.anything(), expect.anything(), expect.anything(), expect.anything(), expect.anything()
      );
    });

    /* --------------- 3. grace period, then higher ------------------ */

    test('at 7:45 PM, past the 5-minute grace, the higher tier applies and is still not an emergency', async () => {
      at('2026-03-04T19:45:00.000Z');
      const j = journey();
      SafeJourney.findOne.mockResolvedValue(j);

      const attention = emergencyService._journeyAttention(j, new Date());
      expect(attention.attentionLevel).toBe('OVERDUE'); // exactly at the boundary, not past it

      at('2026-03-04T19:46:00.000Z');
      await emergencyService._evaluateJourneyDelay(j, women(), req);

      expect(j.status).toBe('DELAYED');
      expect(j.delayedAt).toBeInstanceOf(Date);
      expect(j.delayMinutes).toBe(6);
      // Still not an emergency event, and the audit says so.
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
      expect(Case.create).not.toHaveBeenCalled();
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_DELAYED,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ delayMinutes: 6, graceMinutes: GRACE_MIN, emergencyCreated: false }),
        req
      );
      expect(emergencyService._journeyAttention(j, new Date()).attentionLevel).toBe('DELAYED');
    });

    test('the grace period is per journey, not hardcoded', async () => {
      at('2026-03-04T19:50:00.000Z');
      // 10 minutes late.
      const shortGrace = journey({ delayThresholdMinutes: 5 });
      const longGrace = journey({ delayThresholdMinutes: 30 });
      const now = new Date();

      expect(emergencyService._journeyAttention(shortGrace, now).attentionLevel).toBe('DELAYED');
      expect(emergencyService._journeyAttention(longGrace, now).attentionLevel).toBe('OVERDUE');
    });

    test('a journey with no expected arrival is never called overdue', async () => {
      const j = journey({ expectedArrivalAt: null });
      const attention = emergencyService._journeyAttention(j, new Date());
      expect(attention.attentionLevel).toBe('ON_TIME');
      expect(attention.isOverdue).toBe(false);
    });

    test('a concluded journey is not reported as overdue, whatever its clock says', async () => {
      at('2026-03-04T20:30:00.000Z');
      for (const status of ['COMPLETED', 'ABORTED', 'MISSED_CHECK_IN', 'EXPIRED']) {
        const j = journey({ status });
        expect(emergencyService._journeyAttention(j, new Date()).isOverdue).toBe(false);
        SafeJourney.findOne.mockResolvedValue(j);
        expect(await emergencyService._evaluateJourneyDelay(j, women(), req)).toBe(false);
      }
    });

    /* ------------- 4. the woman confirms she is fine --------------- */

    test('a normal check-in while overdue clears the DELAYED status but not the lateness itself', async () => {
      at('2026-03-04T19:47:00.000Z');
      const j = journey({ status: 'DELAYED', overdueAt: new Date('2026-03-04T19:40:30.000Z'), delayedAt: new Date('2026-03-04T19:45:30.000Z'), delayMinutes: 5 });
      SafeJourney.findOne.mockResolvedValue(j);

      await emergencyService.checkInJourney('journey-1', { lat: 19.2, lng: 73.0, capturedAt: new Date().toISOString() }, women(), req);

      // She confirmed she is fine, so the higher DELAYED tier is cleared.
      expect(j.status).toBe('ON_TRACK');
      expect(j.delayedAt).toBeUndefined();
      expect(j.delayMinutes).toBeUndefined();
      // But 7:47 is still past a 7:40 arrival, so the journey is still late and
      // a responder must keep seeing it. Clearing the signal because she tapped
      // a button would let a genuinely late journey drop off the queue.
      const attention = emergencyService._journeyAttention(j, new Date());
      expect(attention.isOverdue).toBe(true);
      expect(attention.attentionLevel).toBe('DELAYED');
      expect(attention.overdueMinutes).toBe(7);
      // What she is told is that she checked in, not that she is fine.
      expect(j.lastCheckInAt).toEqual(new Date('2026-03-04T19:47:00.000Z'));
      // Confirming she is fine is not an emergency, either.
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
    });

    test('"I am still travelling" records her confirmation and gives a new expected arrival', async () => {
      at('2026-03-04T19:47:00.000Z');
      const j = journey({ status: 'DELAYED', overdueAt: new Date('2026-03-04T19:41:00.000Z'), delayedAt: new Date('2026-03-04T19:46:00.000Z'), delayMinutes: 6 });
      SafeJourney.findOne.mockResolvedValue(j);

      const out = await emergencyService.stillTravelling('journey-1', { lat: 19.2, lng: 73.0, capturedAt: new Date().toISOString() }, women(), req);

      // Her own 20-minute estimate, re-based on the server clock: 7:47 + 20.
      expect(out.expectedArrivalAt).toEqual(new Date('2026-03-04T20:07:00.000Z'));
      expect(out.status).toBe('ON_TRACK');
      expect(out.isOverdue).toBe(false);
      expect(out.attentionLevel).toBe('ON_TIME');
      // The lateness is resolved rather than left to escalate.
      expect(j.delayedAt).toBeUndefined();
      expect(j.overdueAt).toBeUndefined();
      // It is a check-in, recorded like one.
      expect(j.checkIns).toHaveLength(1);
      expect(j.checkIns[0].method).toBe('STILL_TRAVELLING');
      expect(j.lastCheckInAt).toEqual(new Date('2026-03-04T19:47:00.000Z'));
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_CONTINUED,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ wasOverdue: true, newExpectedArrivalAt: new Date('2026-03-04T20:07:00.000Z'), selfReportedFine: true }),
        req
      );
      // Confirming she is fine creates nothing and contacts nobody.
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
      expect(Case.create).not.toHaveBeenCalled();
    });

    test('"I am still travelling" records the arrival it moved away from', async () => {
      at('2026-03-04T19:47:00.000Z');
      const j = journey({ status: 'DELAYED', overdueAt: new Date('2026-03-04T19:41:00.000Z'), delayedAt: new Date('2026-03-04T19:46:00.000Z') });
      SafeJourney.findOne.mockResolvedValue(j);

      await emergencyService.stillTravelling('journey-1', {}, women(), req);

      // The journey field is reset for the new cycle, so the audit is the only
      // surviving record of how late she actually was.
      expect(j.expectedArrivalAt).toEqual(new Date('2026-03-04T20:07:00.000Z'));
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_CONTINUED,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({
          previousExpectedArrivalAt: ARRIVAL,
          newExpectedArrivalAt: new Date('2026-03-04T20:07:00.000Z'),
        }),
        req
      );
    });

    test('"I am still travelling" cannot quietly close an open unsafe alert', async () => {
      at('2026-03-04T19:47:00.000Z');
      // She said she feels unsafe AND she is late. A timing update says nothing
      // about her safety, so the alert a responder is working on must survive.
      const j = journey({ status: 'USER_FEELS_UNSAFE', emergencyEventId: 'evt-1' });
      SafeJourney.findOne.mockResolvedValue(j);

      const out = await emergencyService.stillTravelling('journey-1', {}, women(), req);

      expect(out.status).toBe('USER_FEELS_UNSAFE');
      expect(j.status).toBe('USER_FEELS_UNSAFE');
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_CONTINUED,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ unsafeAlertPreserved: true }),
        req
      );
      // No new event, and the existing one is untouched.
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
    });

    test('"I am still travelling" while on time does not invent a new expected arrival', async () => {      at('2026-03-04T19:25:00.000Z');
      const j = journey();
      SafeJourney.findOne.mockResolvedValue(j);

      const out = await emergencyService.stillTravelling('journey-1', {}, women(), req);

      expect(out.expectedArrivalAt).toEqual(ARRIVAL);
      expect(out.status).toBe('ON_TRACK');
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_CONTINUED,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ wasOverdue: false, newExpectedArrivalAt: null }),
        req
      );
    });

    test('she can complete an overdue journey, and it stops being overdue', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey({ status: 'DELAYED', overdueAt: new Date('2026-03-04T19:41:00.000Z'), delayedAt: new Date('2026-03-04T19:46:00.000Z'), delayMinutes: 10 });
      SafeJourney.findOne.mockResolvedValue(j);

      await emergencyService.completeJourney('journey-1', {}, women(), req);

      expect(j.status).toBe('COMPLETED');
      expect(j.completedAt).toBeInstanceOf(Date);
      expect(emergencyService._journeyAttention(j, new Date()).isOverdue).toBe(false);
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
    });

    /* ------------- 5. SOS and unsafe outrank lateness --------------- */

    test('an SOS on an overdue journey is a real SOS and the journey keeps its own history', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey({ status: 'DELAYED', overdueAt: new Date('2026-03-04T19:41:00.000Z'), delayedAt: new Date('2026-03-04T19:46:00.000Z') });
      SafeJourney.findOne.mockResolvedValue(j);
      SafeJourney.find.mockReturnValue({ select: jest.fn().mockResolvedValue([{ _id: 'j-1' }]) });
      EmergencyEvent.findOne.mockResolvedValue(null);
      EmergencyEvent.create.mockResolvedValue(makeEvent({ type: 'SOS' }));

      await emergencyService.triggerEvent({ type: 'SOS', relatedJourneys: ['journey-1'] }, women(), req);

      expect(EmergencyEvent.create.mock.calls[0][0].type).toBe('SOS');
      // The lateness record is untouched: being late and being in danger are
      // separate facts and both stay on record.
      expect(j.status).toBe('DELAYED');
      expect(j.overdueAt).toBeInstanceOf(Date);
    });

    test('"I feel unsafe" on an overdue journey is an alert, and is never relabelled as merely late', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey({ status: 'DELAYED', overdueAt: new Date('2026-03-04T19:41:00.000Z'), delayedAt: new Date('2026-03-04T19:46:00.000Z') });
      SafeJourney.findOne.mockResolvedValue(j);
      EmergencyEvent.create.mockResolvedValue(makeEvent({ type: 'THREAT_REPORT' }));

      await emergencyService.reportUnsafe('journey-1', { reasonCategory: 'FOLLOWED', lat: 19.2, lng: 73.0, capturedAt: new Date().toISOString() }, women(), req);

      expect(EmergencyEvent.create.mock.calls[0][0].type).toBe('THREAT_REPORT');
      expect(j.status).toBe('USER_FEELS_UNSAFE');
      // The unsafe state outranks the lateness, and the lateness is still
      // recorded rather than discarded.
      const attention = emergencyService._journeyAttention(j, new Date());
      expect(attention.attentionLevel).toBe('DELAYED');
      expect(attention.attentionReason).toMatch(/unsafe/i);
      expect(j.overdueAt).toBeInstanceOf(Date);
    });

    test('the overdue state is left alone once she has reported feeling unsafe', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey({ status: 'USER_FEELS_UNSAFE', emergencyEventId: 'evt-1' });
      SafeJourney.findOne.mockResolvedValue(j);
      expect(await emergencyService._evaluateJourneyDelay(j, women(), req)).toBe(false);
      expect(j.status).toBe('USER_FEELS_UNSAFE');
    });

    /* --------------- 6. responder attention queue ------------------ */

    // As the responder queue sees it: the owner is populated to a name only.
    const queueOne = (overrides = {}) => journey({
      userId: { _id: 'usr-owner', name: 'Asha', role: ROLES.WOMEN_USER },
      ...overrides,
    });

    test('a responder sees the overdue journey as ATTENTION, with no emergency wording', async () => {
      at('2026-03-04T19:47:00.000Z');
      SafeJourney.find.mockReturnValue(chain([queueOne({ status: 'DELAYED', overdueAt: new Date('2026-03-04T19:41:00.000Z'), delayedAt: new Date('2026-03-04T19:46:00.000Z') })]));
      EmergencyEvent.find.mockReturnValue(chain([]));

      const out = await emergencyService.overdueAttention({}, responder(), req);
      const j = out.journeys[0];

      expect(out.classification).toBe('ATTENTION_ONLY');
      expect(out.notAnEmergency).toBe(true);
      expect(j.attentionLevel).toBe('DELAYED');
      expect(j.attentionReason).toBe('Expected arrival time has passed.');
      expect(j.overdueMinutes).toBe(7);
      expect(j.hasEmergencyEvent).toBe(false);
      expect(j.canCreatePoliceEscalation).toBe(false);
      // The facts a responder needs to judge lateness.
      expect(j.destination).toBe('Andheri station');
      expect(j.expectedArrivalAt).toEqual(ARRIVAL);
      expect(j.womanName).toBe('Asha');
    });

    test('the overdue queue discloses no position and no vehicle number', async () => {
      at('2026-03-04T19:47:00.000Z');
      // A journey with real recorded check-ins, so the withholding is proven.
      SafeJourney.find.mockReturnValue(chain([queueOne({
        checkIns: [{ at: new Date(), lat: 19.2, lng: 73.0, accuracy: 11, method: 'MANUAL' }],
      })]));
      EmergencyEvent.find.mockReturnValue(chain([]));

      const out = await emergencyService.overdueAttention({}, responder(), req);
      const j = out.journeys[0];

      // There is no emergency event behind this journey, so there is no consent
      // basis for either. Being able to respond is not permission to locate her.
      expect(j.lastLocation).toBeNull();
      expect(j.vehicleNumber).toBeNull();
      // Non-sensitive operational facts remain available.
      expect(j.vehicleType).toBe('PRIVATE_CAR');
      expect(j.checkInCount).toBe(1);
      // No contact details either: this queue must not harvest them.
      expect(j.phone).toBeUndefined();
      expect(j.email).toBeUndefined();
    });

    test('a journey that is on time is not in the attention queue', async () => {
      at('2026-03-04T19:30:00.000Z');
      SafeJourney.find.mockReturnValue(chain([]));
      EmergencyEvent.find.mockReturnValue(chain([]));
      const out = await emergencyService.overdueAttention({}, responder(), req);
      expect(out.journeys).toEqual([]);
    });

    test('a journey attached to an open SOS is not double-listed as merely late', async () => {
      at('2026-03-04T19:47:00.000Z');
      // An SOS links itself through the event's relatedJourneys and never sets
      // the journey's own emergencyEventId, so the filter has to look both ways.
      const linked = queueOne({ _id: 'jrny-1' });
      SafeJourney.find.mockReturnValue(chain([linked]));
      EmergencyEvent.find.mockReturnValue(chain([{ relatedJourneys: ['jrny-1'] }]));

      const out = await emergencyService.overdueAttention({}, responder(), req);

      // It is a real emergency: it belongs in the emergency queue, where the
      // real actions are, and nowhere near a panel promising there is none.
      expect(out.journeys).toEqual([]);
      expect(out.total).toBe(0);
      expect(EmergencyEvent.find).toHaveBeenCalledWith(
        expect.objectContaining({ relatedJourneys: { $in: ['jrny-1'] } }),
      );
    });

    test('a journey whose emergency is resolved is back in the attention queue', async () => {
      at('2026-03-04T19:47:00.000Z');
      SafeJourney.find.mockReturnValue(chain([queueOne({ _id: 'jrny-1' })]));
      // RESOLVED and CANCELLED events are excluded from the lookup entirely.
      EmergencyEvent.find.mockReturnValue(chain([]));

      const out = await emergencyService.overdueAttention({}, responder(), req);

      expect(out.journeys).toHaveLength(1);
      expect(out.total).toBe(1);
      expect(EmergencyEvent.find).toHaveBeenCalledWith(
        expect.objectContaining({
          status: { $nin: [EMERGENCY_EVENT_STATUSES.RESOLVED, EMERGENCY_EVENT_STATUSES.CANCELLED] },
        }),
      );
    });

    test('the queue references the woman by her real id, not a stringified object', async () => {
      at('2026-03-04T19:47:00.000Z');
      // `userId` arrives populated, so String(userId) would be "[object Object]"
      // for every woman in the queue.
      SafeJourney.find.mockReturnValue(chain([queueOne()]));
      EmergencyEvent.find.mockReturnValue(chain([]));

      const out = await emergencyService.overdueAttention({}, responder(), req);

      expect(out.journeys[0].womanRef).toBe('usr-owner');
    });

    test('a client-supplied target, priority or responder on escalation changes nothing', async () => {
      at('2026-03-04T19:47:00.000Z');
      const j = queueOne({ status: 'DELAYED' });
      SafeJourney.findOne.mockResolvedValue(j);
      // Everything a caller might try to smuggle through the body.
      const out = await emergencyService.escalateAttention(
        'journey-1',
        { reason: 'Worth a look', target: 'POLICE', priority: 'HIGH', escalatedBy: 'usr-not-me', emergencyCreated: true },
        responder(),
        req
      );

      // The responder is whoever the token says, never the body.
      expect(j.attentionEscalatedBy).toBe('usr-resp');
      // "Raising attention" on a late journey is not a dispatch: no event, no
      // case, and above all no police escalation record.
      expect(safetyEscalationService.createEscalation).not.toHaveBeenCalled();
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
      expect(Case.create).not.toHaveBeenCalled();
      // And the item still reports that it cannot become a police escalation.
      expect(out.canCreatePoliceEscalation).toBe(false);
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_ATTENTION_ESCALATED,
        'usr-resp',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ policeNotified: false, emergencyCreated: false, caseCreated: false, scope: 'responder_attention_only' }),
        req
      );
    });

    test('acknowledging records the responder once and creates nothing', async () => {
      at('2026-03-04T19:47:00.000Z');
      const j = queueOne({ status: 'DELAYED' });
      SafeJourney.findOne.mockResolvedValue(j);

      const out = await emergencyService.acknowledgeAttention('journey-1', responder(), req);

      expect(out.attentionAcknowledgedAt).toBeInstanceOf(Date);
      expect(j.attentionAcknowledgedBy).toBe('usr-resp');
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_ATTENTION_ACKNOWLEDGED,
        'usr-resp',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ emergencyCreated: false, notificationSent: false }),
        req
      );
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
      expect(Case.create).not.toHaveBeenCalled();
    });

    test('escalating attention requires a written reason and contacts nobody', async () => {
      at('2026-03-04T19:47:00.000Z');
      const j = queueOne({ status: 'DELAYED' });
      SafeJourney.findOne.mockResolvedValue(j);

      // No reason: refused.
      await expect(emergencyService.escalateAttention('journey-1', {}, responder(), req)).rejects.toMatchObject({ statusCode: 400 });
      await expect(emergencyService.escalateAttention('journey-1', { reason: '  ' }, responder(), req)).rejects.toMatchObject({ statusCode: 400 });

      await emergencyService.escalateAttention('journey-1', { reason: 'Third failed check-in on a late journey' }, responder(), req);

      expect(j.attentionEscalatedBy).toBe('usr-resp');
      expect(j.attentionNote).toBe('Third failed check-in on a late journey');
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_ATTENTION_ESCALATED,
        'usr-resp',
        'SafeJourney',
        'j-1',
        expect.objectContaining({
          scope: 'responder_attention_only',
          emergencyCreated: false,
          caseCreated: false,
          policeNotified: false,
        }),
        req
      );
      // An overdue journey can never become an incident by being escalated.
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
      expect(Case.create).not.toHaveBeenCalled();
    });

    test('escalating a journey that already has a real emergency is refused and pointed at the event', async () => {
      at('2026-03-04T19:47:00.000Z');
      SafeJourney.findOne.mockResolvedValue(queueOne({ emergencyEventId: 'evt-1' }));
      await expect(
        emergencyService.escalateAttention('journey-1', { reason: 'trying to escalate here' }, responder(), req)
      ).rejects.toMatchObject({ statusCode: 409 });
    });

    test('attention cannot be acknowledged or escalated on a concluded journey', async () => {
      at('2026-03-04T19:47:00.000Z');
      for (const status of ['COMPLETED', 'ABORTED', 'MISSED_CHECK_IN', 'EXPIRED']) {
        SafeJourney.findOne.mockResolvedValue(queueOne({ status }));
        await expect(emergencyService.acknowledgeAttention('journey-1', responder(), req)).rejects.toMatchObject({ statusCode: 400 });
        await expect(emergencyService.escalateAttention('journey-1', { reason: 'too late now' }, responder(), req)).rejects.toMatchObject({ statusCode: 400 });
      }
    });

    test('no POLICE role is invented for this feature', () => {
      // The role matrix is unchanged. A police hand-off stays a controlled
      // SafetyEscalation record, which requires a real emergency event.
      expect(Object.values(ROLES)).not.toContain('POLICE');
      expect(ROLES.SAFETY_RESPONDER).toBe('SAFETY_RESPONDER');
    });

    /* ---------------- 7. unauthorized access ---------------------- */

    test('the woman herself cannot browse the responder attention queue', async () => {
      await expect(emergencyService.overdueAttention({}, women(), req)).rejects.toMatchObject({ statusCode: 403 });
    });

    test('auditors and read-only officers are denied the queue and every disposition action', async () => {
      for (const role of [ROLES.AUDITOR, ROLES.READ_ONLY_OFFICER, ROLES.COURT_USER]) {
        const rol = resp(role);
        await expect(emergencyService.overdueAttention({}, rol, req)).rejects.toMatchObject({ statusCode: 403 });
        await expect(emergencyService.acknowledgeAttention('journey-1', rol, req)).rejects.toMatchObject({ statusCode: 403 });
        await expect(emergencyService.escalateAttention('journey-1', { reason: 'let me in' }, rol, req)).rejects.toMatchObject({ statusCode: 403 });
      }
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
    });

    test('another woman cannot acknowledge, escalate or "still travel" a journey she does not own', async () => {
      at('2026-03-04T19:47:00.000Z');
      const stranger = ownerRole(ROLES.WOMEN_USER);
      stranger.id = 'usr-other';
      SafeJourney.findOne.mockResolvedValue(queueOne({ userId: { _id: 'usr-owner', name: 'Asha' } }));

      await expect(emergencyService.stillTravelling('journey-1', {}, stranger, req)).rejects.toMatchObject({ statusCode: 403, message: 'You do not have access to this journey.' });
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
    });

    test('the woman sees the attention tier on her own journey list, computed at read time', async () => {
      at('2026-03-04T19:41:00.000Z');
      // First find is the missed-check-in sweep, second is her journey list.
      // The mock cannot filter by query, so the order is explicit here.
      SafeJourney.find
        .mockReturnValueOnce(chain([]))
        .mockReturnValueOnce(chain([journey()]));
      SafeJourney.countDocuments.mockResolvedValue(1);

      const out = await emergencyService.listJourneys({ page: 1, limit: 20 }, women(), req);
      const j = out.journeys[0];

      expect(j.attentionLevel).toBe('OVERDUE');
      expect(j.isOverdue).toBe(true);
      expect(j.attentionReason).toBe('Expected arrival time has passed.');
      expect(j.graceEndsAt).toEqual(new Date('2026-03-04T19:45:00.000Z'));
    });
  });

  /* ------------------------------------------------------------------ *
   * Part 5: safe journey completion
   *
   * The whole point of this block is that finishing a journey is a real,
   * audited, and reversible-by-nobody event, and that it does NOT quietly
   * conclude anything it has no business concluding.
   * ------------------------------------------------------------------ */
  describe('Part 5: journey completion', () => {
    const START = new Date('2026-03-04T19:20:00.000Z');
    const ARRIVAL = new Date('2026-03-04T19:40:00.000Z');

    beforeEach(() => {
      jest.clearAllMocks();
      jest.useFakeTimers();
      jest.setSystemTime(START);
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    const at = (iso) => { jest.setSystemTime(new Date(iso)); return new Date(iso); };
    const women = () => ({ id: 'usr-owner', role: ROLES.WOMEN_USER });
    const responder = () => ({ id: 'usr-resp', role: ROLES.SAFETY_RESPONDER });

    const journey = (overrides = {}) => {
      const doc = {
        _id: 'j-1',
        journeyId: 'journey-1',
        userId: 'usr-owner',
        status: 'ON_TRACK',
        source: { lat: 19.05, lng: 72.87 },
        destination: 'Andheri station',
        vehicleType: 'PRIVATE_CAR',
        vehicleNumber: 'MH12 AB1234',
        startedAt: START,
        expectedArrivalAt: ARRIVAL,
        estimatedDurationMin: 20,
        completedAt: undefined,
        nextCheckInAt: new Date(START.getTime() + 15 * 60 * 1000),
        checkIns: [],
        emergencyEventId: null,
        save: jest.fn().mockResolvedValue(undefined),
        ...overrides,
      };
      // Mongoose documents expose toObject(); the mock has to as well, or a
      // lifecycle test cannot walk the same methods production does.
      doc.toObject = function toObject() {
        const { save, toObject, ...rest } = this;
        return { ...rest };
      };
      return doc;
    };

    /* ---------------- the whole lifecycle, start to finish ------------- */

    test('start -> active -> check-in -> overdue -> completed, and it stays in her history', async () => {
      // 7:20 PM: she starts the journey. The only findOne here is start's own
      // "is one already running?" check, which must come back empty.
      SafeJourney.findOne.mockResolvedValueOnce(null);
      const startRes = await emergencyService.startJourney(
        {
          destination: 'Andheri station',
          expectedArrivalAt: ARRIVAL.toISOString(),
          vehicleType: 'PRIVATE_CAR',
          source: { lat: 19.05, lng: 72.87, capturedAt: START.toISOString() },
        },
        women(),
        req
      );
      expect(startRes.status).toBe('ACTIVE');
      // The expected arrival is derived from the SERVER clock, so a device with
      // a wrong clock cannot skew the monitoring window.
      expect(startRes.startedAt).toEqual(START);
      expect(startRes.expectedArrivalAt).toEqual(ARRIVAL);

      // From here on, every step acts on the same journey record.
      const started = journey({ status: 'ACTIVE' });
      SafeJourney.findOne.mockResolvedValue(started);

      // 7:30 PM: she checks in on the way.
      at('2026-03-04T19:30:00.000Z');
      const checkedIn = await emergencyService.checkInJourney('journey-1', { lat: 19.15, lng: 72.9 }, women(), req);
      expect(checkedIn.status).toBe('ON_TRACK');
      expect(checkedIn.checkIns).toHaveLength(1);

      // 7:45 PM: five minutes past her expected arrival, so she is overdue.
      at('2026-03-04T19:45:00.000Z');
      expect(emergencyService._journeyAttention(started, new Date()).attentionLevel).toBe('OVERDUE');

      // 7:50 PM: she arrives.
      at('2026-03-04T19:50:00.000Z');
      const done = await emergencyService.completeJourney('journey-1', {}, women(), req);
      expect(done.status).toBe('COMPLETED');
      expect(done.completedAt).toEqual(new Date('2026-03-04T19:50:00.000Z'));

      // History: it is not deleted, it keeps what happened, and the check-in
      // she made on the way is still part of the record.
      expect(started.save).toHaveBeenCalled();
      expect(done.journeyId).toBe('journey-1');
      expect(done.destination).toBe('Andheri station');
      expect(done.checkIns).toHaveLength(1);
      expect(done.lastCheckInAt).toEqual(new Date('2026-03-04T19:30:00.000Z'));
    });

    test('the actual arrival is recorded on the server clock, with the duration', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey();
      SafeJourney.findOne.mockResolvedValue(j);

      const out = await emergencyService.completeJourney('journey-1', {}, women(), req);

      expect(out.actualArrivalAt).toEqual(new Date('2026-03-04T19:50:00.000Z'));
      // 19:20 -> 19:50 is 30 minutes, whatever her device clock says.
      expect(out.actualDurationMin).toBe(30);
      expect(out.expectedArrivalAt).toEqual(ARRIVAL);
      // Ten minutes later than she expected, stated as a plain fact.
      expect(out.minutesVsExpected).toBe(10);
      expect(out.arrivedLate).toBe(true);
      expect(out.arrivedEarly).toBe(false);
    });

    test('completing before the expected arrival is recorded as early, not as an error', async () => {
      at('2026-03-04T19:25:00.000Z');
      const j = journey();
      SafeJourney.findOne.mockResolvedValue(j);

      const out = await emergencyService.completeJourney('journey-1', {}, women(), req);

      expect(out.status).toBe('COMPLETED');
      expect(out.arrivedEarly).toBe(true);
      expect(out.arrivedLate).toBe(false);
      expect(out.minutesVsExpected).toBe(-15);
      // Five minutes of actual journey.
      expect(out.actualDurationMin).toBe(5);
    });

    test('completing with no expected arrival on record still completes', async () => {
      at('2026-03-04T19:25:00.000Z');
      const j = journey({ expectedArrivalAt: null });
      SafeJourney.findOne.mockResolvedValue(j);

      const out = await emergencyService.completeJourney('journey-1', {}, women(), req);

      expect(out.status).toBe('COMPLETED');
      // Nothing to compare against, so nothing is claimed.
      expect(out.minutesVsExpected).toBeNull();
      expect(out.arrivedEarly).toBeNull();
      expect(out.arrivedLate).toBeNull();
      expect(out.actualDurationMin).toBe(5);
    });

    /* ---------------- monitoring and location cleanup ---------------- */

    test('completion stops monitoring: no next check-in is left to miss', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey();
      expect(j.nextCheckInAt).not.toBeNull();
      SafeJourney.findOne.mockResolvedValue(j);

      const out = await emergencyService.completeJourney('journey-1', {}, women(), req);

      // This is what stops the missed-check-in sweep from raising an emergency
      // for a trip she has already finished.
      expect(out.nextCheckInAt).toBeNull();
      expect(j.nextCheckInAt).toBeNull();
      expect(out.monitoringStopped).toBe(true);
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_COMPLETED,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ nextCheckInAt: null, monitoringStopped: true }),
        req
      );
    });

    test('the final authorized position is recorded as a completion check-in', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey();
      SafeJourney.findOne.mockResolvedValue(j);

      const out = await emergencyService.completeJourney(
        'journey-1',
        { lat: 19.21, lng: 72.84, accuracy: 14, capturedAt: '2026-03-04T19:49:58.000Z' },
        women(),
        req
      );

      expect(j.checkIns).toHaveLength(1);
      expect(j.checkIns[0]).toEqual(expect.objectContaining({
        lat: 19.21,
        lng: 72.84,
        accuracy: 14,
        method: 'COMPLETED',
      }));
      // It is an ordinary authorized position, so the existing location gates
      // apply to it: only a viewer cleared for location sees it.
      expect(out.lastLocation).toEqual(expect.objectContaining({ lat: 19.21, lng: 72.84 }));
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_COMPLETED,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ finalLocationRecorded: true }),
        req
      );
    });

    test('a refused or broken position never blocks completion', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey();
      SafeJourney.findOne.mockResolvedValue(j);

      // Half a position, which is not a position.
      const out = await emergencyService.completeJourney('journey-1', { lat: 19.21 }, women(), req);

      expect(out.status).toBe('COMPLETED');
      expect(j.checkIns).toHaveLength(0);
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_COMPLETED,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ finalLocationRecorded: false }),
        req
      );
    });

    test('an out-of-range position is discarded rather than stored', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey();
      SafeJourney.findOne.mockResolvedValue(j);

      await emergencyService.completeJourney('journey-1', { lat: 999, lng: 72.84 }, women(), req);

      expect(j.checkIns).toHaveLength(0);
      expect(j.status).toBe('COMPLETED');
    });

    /* ------------------------ edge cases ------------------------------ */

    test('a duplicate completion is idempotent, not a failure', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey();
      SafeJourney.findOne.mockResolvedValue(j);
      const first = await emergencyService.completeJourney('journey-1', {}, women(), req);
      expect(first.alreadyCompleted).toBeUndefined();

      // The response to the first attempt was lost, so she taps again.
      at('2026-03-04T19:52:00.000Z');
      const retry = await emergencyService.completeJourney('journey-1', { lat: 19.2, lng: 72.8 }, women(), req);

      // She gets her journey back, not an error.
      expect(retry.alreadyCompleted).toBe(true);
      expect(retry.status).toBe('COMPLETED');
      // The first actual arrival stands; a retry does not rewrite it.
      expect(retry.completedAt).toEqual(new Date('2026-03-04T19:50:00.000Z'));
      // And no second position is appended to a closed journey.
      expect(j.checkIns).toHaveLength(0);
      // One completion, one audit line.
      const completions = auditService.log.mock.calls.filter(
        (c) => c[0] === SECURITY_EVENTS.JOURNEY_COMPLETED
      );
      expect(completions).toHaveLength(1);
    });

    test("an already-concluded journey cannot be completed afterwards", async () => {
      at('2026-03-04T19:50:00.000Z');
      for (const status of ['ABORTED', 'MISSED_CHECK_IN', 'EXPIRED']) {
        SafeJourney.findOne.mockResolvedValue(journey({ status }));
        await expect(emergencyService.completeJourney('journey-1', {}, women(), req)).rejects.toMatchObject({
          statusCode: 400,
        });
      }
      expect(auditService.log).not.toHaveBeenCalled();
    });

    test('completing after "I am safe" keeps the trip history intact', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey({
        status: 'CHECKED_IN',
        lastCheckInAt: new Date('2026-03-04T19:35:00.000Z'),
        checkIns: [{ at: new Date('2026-03-04T19:35:00.000Z'), lat: 19.15, lng: 72.9, method: 'MANUAL' }],
      });
      SafeJourney.findOne.mockResolvedValue(j);

      const out = await emergencyService.completeJourney('journey-1', {}, women(), req);

      expect(out.status).toBe('COMPLETED');
      // Her earlier check-in is history, not noise to be cleared.
      expect(out.checkIns).toHaveLength(1);
      expect(out.lastCheckInAt).toEqual(new Date('2026-03-04T19:35:00.000Z'));
      expect(out.checkInCount).toBe(1);
    });

    test('completing after "I feel unsafe" concludes the journey, never the alert', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey({
        status: 'USER_FEELS_UNSAFE',
        emergencyEventId: 'evt-threat-1',
        unsafeAt: new Date('2026-03-04T19:33:00.000Z'),
        unsafeReasonCategory: 'FOLLOWED',
        unsafeReason: 'Someone is following me',
      });
      SafeJourney.findOne.mockResolvedValue(j);

      const out = await emergencyService.completeJourney('journey-1', {}, women(), req);

      // She may well have arrived. That is a fact about the journey.
      expect(out.status).toBe('COMPLETED');
      expect(out.emergencyEventId).toBe('evt-threat-1');
      // It is not a fact about the threat, so the alert is still there for a
      // responder to resolve, and the audit says so in as many words.
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.JOURNEY_COMPLETED,
        'usr-owner',
        'SafeJourney',
        'j-1',
        expect.objectContaining({ emergencyEventId: 'evt-threat-1', emergencyLifecycleUntouched: true }),
        req
      );
      // Completion creates nothing and resolves nothing.
      expect(EmergencyEvent.create).not.toHaveBeenCalled();
      expect(Case.create).not.toHaveBeenCalled();
    });

    test('completing does not resolve an active SOS behind the journey', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey({ status: 'ON_TRACK', emergencyEventId: 'evt-sos-1' });
      SafeJourney.findOne.mockResolvedValue(j);
      const resolveEvent = jest.spyOn(emergencyService, 'resolveEvent');

      await emergencyService.completeJourney('journey-1', {}, women(), req);

      // The emergency lifecycle is a separate machine, and this does not touch it.
      expect(resolveEvent).not.toHaveBeenCalled();
      expect(j.emergencyEventId).toBe('evt-sos-1');
      resolveEvent.mockRestore();
    });

    test('a completed journey is no longer overdue and generates no further alerts', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey({ status: 'DELAYED', overdueAt: new Date('2026-03-04T19:41:00.000Z'), delayedAt: new Date('2026-03-04T19:45:00.000Z') });
      SafeJourney.findOne.mockResolvedValue(j);

      await emergencyService.completeJourney('journey-1', {}, women(), req);

      // An hour later, still nothing: a finished trip is not late any more.
      at('2026-03-05T02:00:00.000Z');
      const attention = emergencyService._journeyAttention(j, new Date());
      expect(attention.attentionLevel).toBe('ON_TIME');
      expect(attention.isOverdue).toBe(false);
      // The lateness facts stay on the record as history.
      expect(j.overdueAt).toEqual(new Date('2026-03-04T19:41:00.000Z'));
    });

    test('a completed journey drops out of the responder attention queue', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey({ status: 'DELAYED' });
      SafeJourney.findOne.mockResolvedValue(j);
      await emergencyService.completeJourney('journey-1', {}, women(), req);
      expect(j.status).toBe('COMPLETED');

      // The queue selects active statuses only, so a finished trip is not in the
      // result set at all — excluded by the filter rather than filtered out
      // item by item, which is what keeps a stale card off the board.
      SafeJourney.find.mockReturnValue(chain([]));
      EmergencyEvent.find.mockReturnValue(chain([]));
      const out = await emergencyService.overdueAttention({}, responder(), req);

      const filter = SafeJourney.find.mock.calls[0][0];
      expect(filter.status.$in).toEqual(['ACTIVE', 'ON_TRACK', 'CHECKED_IN', 'DELAYED']);
      expect(filter.status.$in).not.toContain('COMPLETED');
      expect(out.journeys).toEqual([]);
    });

    test('a completed journey cannot be acknowledged or escalated by a responder', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey({ status: 'COMPLETED', completedAt: new Date('2026-03-04T19:50:00.000Z') });
      SafeJourney.findOne.mockResolvedValue(j);

      await expect(emergencyService.acknowledgeAttention('journey-1', responder(), req)).rejects.toMatchObject({ statusCode: 400 });
      await expect(emergencyService.escalateAttention('journey-1', { reason: 'still late' }, responder(), req)).rejects.toMatchObject({ statusCode: 400 });
    });

    /* ----------------------------- IDOR ------------------------------- */

    test("another woman cannot complete somebody else's journey", async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey();
      SafeJourney.findOne.mockResolvedValue(j);

      await expect(
        emergencyService.completeJourney('journey-1', { lat: 19.2, lng: 72.8 }, { id: 'usr-stranger', role: ROLES.WOMEN_USER }, req)
      ).rejects.toMatchObject({ statusCode: 403 });

      // Nothing changed and nothing was recorded on her behalf.
      expect(j.status).toBe('ON_TRACK');
      expect(j.completedAt).toBeUndefined();
      expect(j.save).not.toHaveBeenCalled();
      expect(auditService.log).not.toHaveBeenCalled();
    });

    test('a responder cannot complete a journey on her behalf', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey();
      SafeJourney.findOne.mockResolvedValue(j);

      // Completion is hers alone: a responder concluding a trip would be
      // inventing an arrival.
      await expect(
        emergencyService.completeJourney('journey-1', {}, responder(), req)
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(auditService.log).not.toHaveBeenCalled();
    });

    test('a client cannot forge the arrival time, the owner or the status', async () => {
      at('2026-03-04T19:50:00.000Z');
      const j = journey();
      SafeJourney.findOne.mockResolvedValue(j);

      // The route passes the body through, so the service is the layer that has
      // to refuse to believe any of it.
      const out = await emergencyService.completeJourney(
        'journey-1',
        { lat: 19.21, lng: 72.84, completedAt: '2020-01-01T00:00:00.000Z', status: 'ABORTED', userId: 'usr-someone-else' },
        women(),
        req
      );

      // The arrival is the server's clock, not the six-year-old date sent here.
      expect(out.completedAt).toEqual(new Date('2026-03-04T19:50:00.000Z'));
      expect(j.completedAt).toEqual(new Date('2026-03-04T19:50:00.000Z'));
      // The status came from the completion itself, not from the body.
      expect(j.status).toBe('COMPLETED');
      // The owner is the token's, so the journey is still hers.
      expect(String(j.userId)).toBe('usr-owner');
      // The position, which IS a real field, is still honoured.
      expect(j.checkIns).toHaveLength(1);
    });

    test('an unknown journey id is a 404, not a silent success', async () => {
      SafeJourney.findOne.mockResolvedValue(null);
      await expect(emergencyService.completeJourney('journey-nope', {}, women(), req)).rejects.toMatchObject({
        statusCode: 404,
      });
    });
  });
});

describe('Part 6: Safety responder experience (authorized queue, journey summaries, response actions, audits)', () => {
  const journeyDoc = {
    _id: 'j-1',
    journeyId: 'journey-1',
    status: 'ACTIVE',
    destination: 'Charni Road',
    locationMode: 'LIVE',
    startedAt: new Date('2026-09-24T10:00:00.000Z'),
    completedAt: null,
    expectedArrivalAt: new Date('2026-09-24T10:40:00.000Z'),
    delayedAt: null,
    delayMinutes: null,
    abortedReason: null,
    lastCheckInAt: new Date('2026-09-24T10:25:00.000Z'),
    checkIns: [
      { _id: 'c-src', at: new Date('2026-09-24T10:01:00.000Z'), lat: 19.05, lng: 72.87, address: 'Bazar' },
      { _id: 'c-last', at: new Date('2026-09-24T10:25:00.000Z'), lat: 18.97, lng: 72.82, address: 'Churchgate' },
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(makeEvent({ reportedBy: { _id: 'usr-owner' } })) });
    SafeJourney.find.mockReturnValue(chain([]));
  });

  // Only the batched journey-summary query (`_id: { $in: [...] }`) returns the
  // linked journey; every other find (lazy timer evaluator, etc.) stays empty.
  const withLinkedJourney = () => {
    SafeJourney.find.mockImplementation((q) => (q && q._id && q._id.$in ? chain([journeyDoc]) : chain([])));
  };

  describe('responder queue is backend-authorized with journey summaries (last known location only)', () => {
    test('SAFETY_RESPONDER board attaches linked journey summaries without leaking history or identity', async () => {
      const responder = resp(ROLES.SAFETY_RESPONDER);
      EmergencyEvent.find.mockReturnValue(chain([makeEvent({ relatedJourneys: ['j-1'], locationShared: true })]));
      EmergencyEvent.countDocuments.mockResolvedValue(1);
      withLinkedJourney();

      const out = await emergencyService.listEvents({}, { page: 1, limit: 50 }, responder, req);

      expect(out.events).toHaveLength(1);
      expect(SafeJourney.find).toHaveBeenCalledWith({ _id: { $in: ['j-1'] } });
      const summary = out.events[0].journeys[0];
      expect(summary.journeyId).toBe('journey-1');
      expect(summary.status).toBe('ACTIVE');
      expect(summary.locationMode).toBe('LIVE');
      // Part 3: the fix's quality travels with it, so a coarse last-known
      // position is visibly coarse instead of looking precise.
      expect(summary.lastLocation).toEqual({
        lat: 18.97,
        lng: 72.82,
        accuracy: null,
        address: 'Churchgate',
        capturedAt: new Date('2026-09-24T10:25:00.000Z'),
        recordedAt: new Date('2026-09-24T10:25:00.000Z'),
      });
      expect(summary.createdAt).toBeUndefined();
      expect(summary.userId).toBeUndefined();
      expect(summary.checkIns).toBeUndefined();
      expect(summary.emergencyEventId).toBeUndefined();
      // Coordinates policy: a responder sees the latest known position, never the history.
      expect(JSON.stringify(summary)).not.toContain('19.05');
    });

    test('journey summaries are resolved in ONE batched find across the queue, not per event', async () => {
      const responder = resp(ROLES.SAFETY_RESPONDER);
      EmergencyEvent.find.mockReturnValue(chain([
        makeEvent({ _id: 'evt-1', relatedJourneys: ['j-1'] }),
        makeEvent({ _id: 'evt-2', eventId: 'evt-uuid-2' }),
      ]));
      EmergencyEvent.countDocuments.mockResolvedValue(2);
      withLinkedJourney();

      const out = await emergencyService.listEvents({}, { page: 1, limit: 50 }, responder, req);

      const batchCalls = SafeJourney.find.mock.calls.filter(([q]) => q && q._id && q._id.$in);
      expect(batchCalls).toHaveLength(1);
      expect(SafeJourney.find).toHaveBeenCalledWith({ _id: { $in: ['j-1'] } });
      expect(out.events[0].journeys).toHaveLength(1);
      expect(out.events[1].journeys).toEqual([]);
    });

    test('list rendering emits NO view audits (no EMERGENCY_VIEWED/JOURNEY_VIEWED on a queue refresh)', async () => {
      const responder = resp(ROLES.SAFETY_RESPONDER);
      EmergencyEvent.find.mockReturnValue(chain([makeEvent({ relatedJourneys: ['j-1'] })]));
      EmergencyEvent.countDocuments.mockResolvedValue(1);
      withLinkedJourney();

      await emergencyService.listEvents({}, { page: 1, limit: 50 }, responder, req);

      expect(auditService.log).not.toHaveBeenCalledWith(SECURITY_EVENTS.EMERGENCY_VIEWED, expect.anything(), expect.anything(), expect.anything(), expect.anything(), expect.anything());
      expect(auditService.log).not.toHaveBeenCalledWith(SECURITY_EVENTS.JOURNEY_VIEWED, expect.anything(), expect.anything(), expect.anything(), expect.anything(), expect.anything());
    });
  });

  describe('server-side queue filters via CSV (validated against real enums)', () => {
    test('status and type accept comma-separated values and become $in predicates', async () => {
      const responder = resp(ROLES.SAFETY_RESPONDER);
      EmergencyEvent.find.mockReturnValue(chain([]));
      EmergencyEvent.countDocuments.mockResolvedValue(0);

      await emergencyService.listEvents({ status: 'TRIGGERED,RESPONDING', type: 'SOS,SILENT_SOS' }, { page: 1, limit: 50 }, responder, req);

      expect(EmergencyEvent.find).toHaveBeenCalledWith(expect.objectContaining({
        status: { $in: ['TRIGGERED', 'RESPONDING'] },
        type: { $in: ['SOS', 'SILENT_SOS'] },
      }));
    });

    test('unknown status or type token is rejected with a 400, never silently dropped', async () => {
      const responder = resp(ROLES.SAFETY_RESPONDER);

      await expect(emergencyService.listEvents({ status: 'HACKED' }, {}, responder, req)).rejects.toMatchObject({ statusCode: 400 });
      await expect(emergencyService.listEvents({ type: 'MISSED_CHECK_IN' }, {}, responder, req)).rejects.toMatchObject({ statusCode: 400 });
    });
  });

  describe('respondEvent: official response start transition with audit (Part 6)', () => {
    test('ACKNOWLEDGED → RESPONDING, self-assign if unassigned, EMERGENCY_RESPONSE_STARTED audited', async () => {
      const responder = resp(ROLES.SAFETY_RESPONDER);
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(makeEvent({ status: 'ACKNOWLEDGED' })) });

      const out = await emergencyService.respondEvent('evt-uuid-1', responder, req);

      expect(out.status).toBe(EMERGENCY_EVENT_STATUSES.RESPONDING);
      expect(out.responder.id).toBe('usr-resp');
      const event = await EmergencyEvent.findOne.mock.results[0].value.populate();
      expect(event.save).toHaveBeenCalled();
      expect(event.statusHistory.at(-1).status).toBe(EMERGENCY_EVENT_STATUSES.RESPONDING);
      expect(event.statusHistory.at(-1).changedBy).toBe('usr-resp');
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.EMERGENCY_RESPONSE_STARTED,
        'usr-resp',
        'EmergencyEvent',
        'evt-1',
        { eventId: 'evt-uuid-1' },
        req
      );
    });

    test('role without EMERGENCY_RESPOND is denied and the attempt is audited', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);

      await expect(emergencyService.respondEvent('evt-uuid-1', women, req)).rejects.toMatchObject({
        statusCode: 403,
        message: 'Insufficient permissions to start an emergency response.',
      });
      expect(auditService.logNoWait).toHaveBeenCalledWith(SECURITY_EVENTS.UNAUTHORIZED_EMERGENCY_ATTEMPT, 'usr-owner', 'EmergencyEvent', null, { detail: expect.stringContaining('respond to emergency') }, req);
      expect(EmergencyEvent.findOne).not.toHaveBeenCalled();
    });

    test('terminal states are enforced: RESOLVED cannot go to RESPONDING', async () => {
      const responder = resp(ROLES.SAFETY_RESPONDER);
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(makeEvent({ status: 'RESOLVED' })) });

      await expect(emergencyService.respondEvent('evt-uuid-1', responder, req)).rejects.toMatchObject({ statusCode: 400 });
      expect(auditService.log).not.toHaveBeenCalledWith(SECURITY_EVENTS.EMERGENCY_RESPONSE_STARTED, expect.anything(), expect.anything(), expect.anything(), expect.anything(), expect.anything());
    });
  });

  describe('detail view audits and IDOR for Part 6', () => {
    test('non-owner responder opening an event with a linked journey audits EMERGENCY_VIEWED + JOURNEY_VIEWED + LOCATION_ACCESSED once', async () => {
      const responder = resp(ROLES.SAFETY_RESPONDER);
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(makeEvent({ relatedJourneys: ['j-1'], locationShared: true, assignedResponder: 'usr-resp' })) });
      withLinkedJourney();

      const out = await emergencyService.getEvent('evt-uuid-1', responder, req);

      expect(out.eventId).toBe('evt-uuid-1');
      expect(out.journeys).toHaveLength(1);
      expect(auditService.log).toHaveBeenCalledWith(SECURITY_EVENTS.EMERGENCY_VIEWED, 'usr-resp', 'EmergencyEvent', 'evt-1', { eventId: 'evt-uuid-1' }, req);
      expect(auditService.log).toHaveBeenCalledWith(SECURITY_EVENTS.JOURNEY_VIEWED, 'usr-resp', 'EmergencyEvent', 'evt-1', { eventId: 'evt-uuid-1', journeyCount: 1 }, req);
      expect(auditService.log).toHaveBeenCalledWith(SECURITY_EVENTS.LOCATION_ACCESSED, 'usr-resp', 'EmergencyEvent', 'evt-1', { eventId: 'evt-uuid-1' }, req);
    });

    test('owner viewing their own event emits none of the responder-view audits', async () => {
      const owner = ownerRole(ROLES.WOMEN_USER);
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(makeEvent({ locationShared: true })) });

      await emergencyService.getEvent('evt-uuid-1', owner, req);

      expect(auditService.log).not.toHaveBeenCalledWith(SECURITY_EVENTS.EMERGENCY_VIEWED, expect.anything(), expect.anything(), expect.anything(), expect.anything(), expect.anything());
      expect(auditService.log).not.toHaveBeenCalledWith(SECURITY_EVENTS.JOURNEY_VIEWED, expect.anything(), expect.anything(), expect.anything(), expect.anything(), expect.anything());
      expect(auditService.log).not.toHaveBeenCalledWith(SECURITY_EVENTS.LOCATION_ACCESSED, expect.anything(), expect.anything(), expect.anything(), expect.anything(), expect.anything());
    });

    test('viewing denied (no EMERGENCY_VIEW) is 404 and the attempt is audited', async () => {
      // 404, not 403: this caller's query is scoped to their own id, so an event
      // that is not theirs is indistinguishable from one that does not exist and
      // the endpoint cannot be used to enumerate real event ids. The attempt is
      // still recorded, which is the part an access log is actually for.
      const cold = makeUser(ROLES.READ_ONLY_OFFICER, 'usr-cold');
      // The stored event belongs to usr-owner, so the owner-scoped query cannot
      // select it. The mock returns a real event anyway; the service re-checks
      // ownership on the loaded document rather than trusting the filter.
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(makeEvent()) });

      await expect(emergencyService.getEvent('evt-uuid-1', cold, req)).rejects.toMatchObject({
        statusCode: 404,
        message: 'Emergency event not found.',
      });
      // The lookup was owner-scoped, so no other woman's row was ever read.
      expect(EmergencyEvent.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ eventId: 'evt-uuid-1', reportedBy: 'usr-cold' })
      );
      expect(auditService.logNoWait).toHaveBeenCalledWith(SECURITY_EVENTS.UNAUTHORIZED_EMERGENCY_ATTEMPT, 'usr-cold', 'EmergencyEvent', null, { detail: expect.stringContaining('view emergency') }, req);
    });
  });

  describe('responder boundary: no direct journey endpoints, resolve stays manage-only', () => {
    test('SAFETY_RESPONDER cannot start, browse, or check in to journeys (JOURNEY_TRACK only for owners)', async () => {
      const responder = resp(ROLES.SAFETY_RESPONDER);

      await expect(emergencyService.startJourney({ destination: 'Home' }, responder, req)).rejects.toMatchObject({ statusCode: 403 });
      await expect(emergencyService.listJourneys({}, responder, req)).rejects.toMatchObject({ statusCode: 403 });

      SafeJourney.findOne.mockResolvedValue({ _id: 'j-1', journeyId: 'journey-1', userId: 'usr-other', status: 'ACTIVE', checkInIntervalMinutes: 15, checkIns: [] });
      await expect(emergencyService.checkInJourney('journey-1', { lat: 19.05, lng: 72.87, address: 'Bazar' }, responder, req)).rejects.toMatchObject({
        statusCode: 403,
        message: 'You do not have access to this journey.',
      });
    });

    test('resolveEvent requires EMERGENCY_MANAGE: an owner survivor resolving is denied (no case-close powers via journey path)', async () => {
      const women = ownerRole(ROLES.WOMEN_USER);

      await expect(emergencyService.resolveEvent('evt-uuid-1', women, req)).rejects.toMatchObject({ statusCode: 403 });
      expect(auditService.logNoWait).toHaveBeenCalledWith(SECURITY_EVENTS.UNAUTHORIZED_EMERGENCY_ATTEMPT, 'usr-owner', 'EmergencyEvent', null, { detail: expect.stringContaining('resolve emergency') }, req);
    });
  });
});

describe('Part 8: security & privacy audit regression — location bounds, SOS replay, least privilege', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    EmergencyEvent.find.mockReturnValue(chain([]));
    SafeJourney.find.mockReturnValue(chain([]));
    EmergencyEvent.countDocuments.mockResolvedValue(0);
    EmergencyEvent.findOne.mockReturnValue(null);
  });

  test('shareLocation rejects out-of-range latitude at the service boundary (400, nothing stored or audited)', async () => {
    const women = ownerRole(ROLES.WOMEN_USER);
    const ev = makeEvent({ reportedBy: { _id: 'usr-owner', role: ROLES.WOMEN_USER } });
    EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev) });

    await expect(emergencyService.shareLocation('evt-uuid-1', { lat: 999, lng: 72.87, address: 'Far away' }, women, req))
      .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('geographic bounds') });
    expect(ev.save).not.toHaveBeenCalled();
    expect(auditService.log).not.toHaveBeenCalled();
  });

  test('shareLocation rejects non-finite coordinates (Infinity) at the service boundary', async () => {
    const women = ownerRole(ROLES.WOMEN_USER);
    const ev = makeEvent({ reportedBy: { _id: 'usr-owner', role: ROLES.WOMEN_USER } });
    EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev) });

    await expect(emergencyService.shareLocation('evt-uuid-1', { lat: Infinity, lng: 72.87 }, women, req))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(ev.save).not.toHaveBeenCalled();
    expect(auditService.log).not.toHaveBeenCalled();
  });

  test('shareLocation accepts in-range coordinates, flips locationShared on, and audits LOCATION_SHARED', async () => {
    const women = ownerRole(ROLES.WOMEN_USER);
    const ev = makeEvent({ reportedBy: { _id: 'usr-owner', role: ROLES.WOMEN_USER }, locationShared: false });
    EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev) });

    const out = await emergencyService.shareLocation('evt-uuid-1', { lat: '19.05', lng: '72.87', accuracy: '12.4', address: 'Bazar' }, women, req);
    expect(ev.location.lat).toBe(19.05);
    expect(ev.location.lng).toBe(72.87);
    expect(ev.location.accuracy).toBe(12.4);
    expect(ev.locationShared).toBe(true);
    expect(ev.save).toHaveBeenCalled();
    expect(auditService.log).toHaveBeenCalledWith(SECURITY_EVENTS.LOCATION_SHARED, 'usr-owner', 'EmergencyEvent', 'evt-1', expect.objectContaining({ eventId: 'evt-uuid-1' }), req);
    expect(out.locationShared).toBe(true);
  });

  test('a second active SOS is rejected server-side with 409 and no duplicate is created', async () => {
    const women = ownerRole(ROLES.WOMEN_USER);
    EmergencyEvent.findOne.mockResolvedValue({ eventId: 'existing-sos', status: 'RESPONDING' });

    await expect(emergencyService.triggerEvent({ type: 'SOS', description: 'again' }, women, req))
      .rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('already have an active SOS') });
    expect(EmergencyEvent.create).not.toHaveBeenCalled();
  });

  test('a second SOS is permitted once the previous one is SAFE (status no longer active)', async () => {
    const women = ownerRole(ROLES.WOMEN_USER);
    EmergencyEvent.findOne.mockReturnValue(null);
    const saved = makeEvent({ reportedBy: 'usr-owner' });
    saved.save.mockResolvedValue(saved);
    EmergencyEvent.create.mockResolvedValue(saved);

    const out = await emergencyService.triggerEvent({ type: 'SOS' }, women, req);
    expect(out.status).toBe(EMERGENCY_EVENT_STATUSES.TRIGGERED);
    expect(EmergencyEvent.create).toHaveBeenCalledTimes(1);
  });

  test('a second SOS is also permitted after a CANCELLED event (terminal status, no active alert)', async () => {
    const women = ownerRole(ROLES.WOMEN_USER);
    EmergencyEvent.findOne.mockReturnValue(null);
    const saved = makeEvent({ reportedBy: 'usr-owner' });
    saved.save.mockResolvedValue(saved);
    EmergencyEvent.create.mockResolvedValue(saved);

    await emergencyService.triggerEvent({ type: 'SOS' }, women, req);
    expect(EmergencyEvent.create).toHaveBeenCalledTimes(1);
  });

  test('AUDITOR (EMERGENCY_VIEW, no manage/ownership) reads an event but NEVER the live location', async () => {
    const auditor = makeUser(ROLES.AUDITOR, 'usr-audit');
    const ev = makeEvent({ reportedBy: { _id: 'usr-owner', role: ROLES.WOMEN_USER }, locationShared: true, location: { lat: 19.05, lng: 72.87 } });
    EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(ev) });

    const out = await emergencyService.getEvent('evt-uuid-1', auditor, req);
    expect(out.location).toBe(null);
    // No LOCATION_ACCESSED audit may fire for a non-authorized party.
    expect(auditService.log).not.toHaveBeenCalledWith(SECURITY_EVENTS.LOCATION_ACCESSED, expect.anything(), expect.anything(), expect.anything(), expect.anything(), expect.anything());
  });

  test('READ_ONLY_OFFICER is denied every women-safety mutation and browse server-side', async () => {
    const rol = ownerRole(ROLES.READ_ONLY_OFFICER);
    // A record that does exist and does not belong to him, so the getEvent
    // refusal below is a refusal rather than a lookup that simply found nothing.
    EmergencyEvent.findOne.mockReturnValue({
      populate: jest.fn().mockResolvedValue(
        makeEvent({ reportedBy: { _id: 'usr-other', name: 'Other', email: 'o@t.local', role: ROLES.WOMEN_USER } })
      ),
    });

    await expect(emergencyService.triggerEvent({ type: 'SOS' }, rol, req)).rejects.toMatchObject({ statusCode: 403 });
    await expect(emergencyService.listEvents({}, {}, rol, req)).rejects.toMatchObject({ statusCode: 403 });
    // 404, not 403: he holds no EMERGENCY_VIEW, so his query is scoped to his own
    // id and a real event belonging to somebody else is indistinguishable from a
    // missing one. The denial is audited.
    await expect(emergencyService.getEvent('evt-uuid-1', rol, req)).rejects.toMatchObject({ statusCode: 404 });
    await expect(emergencyService.startJourney({ destination: 'Home' }, rol, req)).rejects.toMatchObject({ statusCode: 403 });
    await expect(emergencyService.createContact({ name: 'A', phone: '+919876543210' }, rol, req)).rejects.toMatchObject({ statusCode: 403 });
  });
});
// ============================================================================
// PART 6: SAFETY OFFICER REAL-TIME OPERATIONAL DASHBOARD
// The dashboard answers one question — "which situations need me right now?" —
// so the whole feature is a disclosure surface. These tests pin the answer for
// every role in the system, so a permission added for convenience anywhere
// cannot quietly widen the emergency dashboard.
// ============================================================================
describe('PART 6 — responder dashboard authorization matrix', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    SafeJourney.find.mockReturnValue(chain([]));
    EmergencyEvent.find.mockReturnValue(chain([]));
    EmergencyEvent.countDocuments.mockResolvedValue(0);
    SafeJourney.countDocuments.mockResolvedValue(0);
    SafetyEscalation.countDocuments.mockResolvedValue(0);
  });

  // The nine roles the brief names, with the access each one is EXPECTED to
  // have. `null` means "must be refused". Pinned as a table on purpose: an
  // expectation written role-by-role inside each test drifts, whereas this one
  // is reviewable at a glance and fails loudly on any change.
  const DASHBOARD = [ROLES.SAFETY_RESPONDER, ROLES.SUPER_ADMIN];
  // Acknowledging a live emergency needs EMERGENCY_RESPOND or EMERGENCY_MANAGE,
  // so a senior/super officer may work an emergency directly. What they do NOT
  // get is the dashboard itself, and a safety escalation to create.
  const MATRIX = [
    { role: ROLES.SAFETY_RESPONDER, dashboard: true, listEvents: true, acknowledge: true, attentionQueue: true },
    { role: ROLES.SUPER_ADMIN, dashboard: true, listEvents: true, acknowledge: true, attentionQueue: true },
    { role: ROLES.SENIOR_OFFICER, dashboard: false, listEvents: true, acknowledge: true, attentionQueue: true },
    { role: ROLES.SUPER_OFFICER, dashboard: false, listEvents: true, acknowledge: true, attentionQueue: true },
    { role: ROLES.INVESTIGATION_OFFICER, dashboard: false, listEvents: true, acknowledge: false, attentionQueue: false },
    { role: ROLES.AUDITOR, dashboard: false, listEvents: true, acknowledge: false, attentionQueue: false },
    // A WOMEN_USER has no responder feed and no attention queue. Her own safety
    // is read through /safety-profile/safety-status, which returns a single
    // derived headline for HER OWN records, and her own SOS by id. There is no
    // platform-wide list she may see, not even one filtered to her own rows,
    // because a feed is a navigation surface and it would only ever be one
    // click from the responder's version of the same screen.
    { role: ROLES.WOMEN_USER, dashboard: false, listEvents: false, acknowledge: false, attentionQueue: false },
    { role: ROLES.FORENSIC_OFFICER, dashboard: false, listEvents: false, acknowledge: false, attentionQueue: false },
    { role: ROLES.LEGAL_OFFICER, dashboard: false, listEvents: false, acknowledge: false, attentionQueue: false },
    { role: ROLES.COURT_USER, dashboard: false, listEvents: false, acknowledge: false, attentionQueue: false },
    { role: ROLES.READ_ONLY_OFFICER, dashboard: false, listEvents: false, acknowledge: false, attentionQueue: false },
  ];

  test('the matrix itself matches the permission table it claims to enforce', () => {
    for (const row of MATRIX) {
      const perms = ROLE_PERMISSIONS[row.role] || [];
      expect(DASHBOARD.includes(row.role)).toBe(row.dashboard);
      expect(perms.includes('safety.emergency_view')).toBe(row.listEvents);
      expect(
        perms.includes('safety.emergency_respond') || perms.includes('safety.emergency_manage')
      ).toBe(row.acknowledge);
      expect(
        perms.includes('safety.emergency_respond') || perms.includes('safety.emergency_manage')
      ).toBe(row.attentionQueue);
    }
  });

  test('the dashboard counts are reachable ONLY by SAFETY_RESPONDER and SUPER_ADMIN', async () => {
    for (const row of MATRIX) {
      const user = makeUser(row.role, `usr-${row.role}`);
      // Cleared per role: a denied read must not merely come after an allowed
      // one in the same loop and appear quiet.
      SafetyEscalation.countDocuments.mockClear();
      if (row.dashboard) {
        const out = await emergencyService.responderDashboard(user, req);
        expect(out.counts).toEqual(
          expect.objectContaining({
            activeSos: expect.any(Number),
            feelUnsafe: expect.any(Number),
            overdueJourneys: expect.any(Number),
            activeJourneys: expect.any(Number),
            openEscalations: expect.any(Number),
          })
        );
      } else {
        await expect(emergencyService.responderDashboard(user, req)).rejects.toMatchObject({ statusCode: 403 });
      }
      // No role outside the dashboard roster may learn a denial by side effect.
      if (!row.dashboard) {
        expect(SafetyEscalation.countDocuments).not.toHaveBeenCalled();
      }
    }
  });

  test('every other safety endpoint agrees with the matrix, role by role', async () => {
    for (const row of MATRIX) {
      const user = makeUser(row.role, `usr-${row.role}`);

      if (row.listEvents) {
        // Every allowed employee role reads the response chain.
        await expect(emergencyService.listEvents({}, {}, user, req)).resolves.toBeTruthy();
      } else {
        await expect(emergencyService.listEvents({}, {}, user, req)).rejects.toMatchObject({ statusCode: 403 });
      }

      if (row.attentionQueue) {
        await expect(emergencyService.overdueAttention({}, user, req)).resolves.toBeTruthy();
      } else {
        await expect(emergencyService.overdueAttention({}, user, req)).rejects.toMatchObject({ statusCode: 403 });
      }

      const event = makeEvent({ reportedBy: { _id: 'usr-owner', role: ROLES.WOMEN_USER } });
      event.relatedJourneys = [];
      EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(event) });

      if (row.acknowledge) {
        await expect(emergencyService.acknowledgeEvent('evt-uuid-1', user, req)).resolves.toBeTruthy();
      } else {
        await expect(emergencyService.acknowledgeEvent('evt-uuid-1', user, req)).rejects.toMatchObject({ statusCode: 403 });
      }
    }
  });

  test('a denied dashboard read is audited as a security event', async () => {
    await expect(emergencyService.responderDashboard(makeUser(ROLES.LEGAL_OFFICER), req)).rejects.toMatchObject({ statusCode: 403 });
    expect(auditService.logNoWait).toHaveBeenCalledWith(
      SECURITY_EVENTS.UNAUTHORIZED_EMERGENCY_ATTEMPT,
      'usr-owner',
      'EmergencyEvent',
      null,
      { detail: expect.stringContaining('responder dashboard denied') },
      req
    );
  });

  test('the dashboard counts are counted, not guessed from a capped page', async () => {
    SafeJourney.countDocuments.mockResolvedValue(412);
    EmergencyEvent.countDocuments
      .mockResolvedValueOnce(3)  // active SOS
      .mockResolvedValueOnce(2); // feel unsafe
    SafetyEscalation.countDocuments.mockResolvedValue(5);
    SafeJourney.find.mockReturnValue(chain([{ _id: 'j1' }, { _id: 'j2' }]));

    const out = await emergencyService.responderDashboard(resp(ROLES.SAFETY_RESPONDER), req);

    // 412 live journeys with 3 SOS and 2 unsafe is the case a client-side count
    // gets wrong: the events page caps at 100 and would under-report.
    expect(out.counts).toEqual({
      activeSos: 3,
      feelUnsafe: 2,
      overdueJourneys: 2,
      activeJourneys: 412,
      openEscalations: 5,
    });
    expect(out.requiresAttention).toBe(12);
    expect(EmergencyEvent.countDocuments).toHaveBeenCalledWith(
      expect.objectContaining({ type: expect.objectContaining({ $in: ['SOS', 'SILENT_SOS', 'VOICE_SOS'] }) })
    );
    expect(SafeJourney.countDocuments).toHaveBeenCalledWith(
      expect.objectContaining({ status: expect.objectContaining({ $in: expect.arrayContaining(['ACTIVE', 'ON_TRACK', 'CHECKED_IN', 'DELAYED', 'USER_FEELS_UNSAFE']) }) })
    );
  });

  test('a journey attached to an open emergency is not counted as merely overdue', async () => {
    // The same helper the queue uses, so the card and the list cannot disagree.
    SafeJourney.find.mockReturnValueOnce(chain([{ _id: 'j1' }, { _id: 'j2' }]));
    EmergencyEvent.find.mockReturnValueOnce(chain([{ relatedJourneys: ['j1'] }]));

    const out = await emergencyService.responderDashboard(resp(ROLES.SAFETY_RESPONDER), req);
    expect(out.counts.overdueJourneys).toBe(1);
  });

  test('a closed emergency puts its journey back into the overdue count', async () => {
    SafeJourney.find.mockReturnValueOnce(chain([{ _id: 'j1' }]));
    // A RESOLVED event is filtered out by the $nin, so j1 is not "attached to
    // an open event" and the journey is late again — as it should be.
    EmergencyEvent.find.mockReturnValueOnce(chain([]));

    const out = await emergencyService.responderDashboard(resp(ROLES.SAFETY_RESPONDER), req);
    expect(out.counts.overdueJourneys).toBe(1);
    expect(EmergencyEvent.find).toHaveBeenCalledWith(
      expect.objectContaining({
        status: expect.objectContaining({ $nin: ['RESOLVED', 'CANCELLED'] }),
      })
    );
  });

  test('the overdue queue shows where the trip started, and still no position', async () => {
    // A responder needs to read a late trip as "Home → Andheri station" to judge
    // it. The origin is text she typed, so it is safe to show; the position is
    // not, because an overdue journey has no emergency event behind it.
    const journey = {
      journeyId: 'jrn-late',
      _id: 'jid-late',
      status: 'ON_TRACK',
      userId: { _id: 'usr-owner', name: 'Asha' },
      source: 'Home',
      destination: 'Andheri station',
      vehicleType: 'PRIVATE_CAR',
      vehicleNumber: 'MH12 AB1234',
      expectedArrivalAt: new Date(Date.now() - 25 * 60000),
      startedAt: new Date(Date.now() - 40 * 60000),
      checkIns: [{ lat: 19.05, lng: 72.87, accuracy: 12, capturedAt: new Date() }],
      save: jest.fn(),
    };
    SafeJourney.find.mockReturnValue(chain([journey]));
    EmergencyEvent.find.mockReturnValue(chain([]));

    const out = await emergencyService.overdueAttention({}, resp(ROLES.SAFETY_RESPONDER), req);
    const row = out.journeys[0];

    expect(row.source).toBe('Home');
    expect(row.destination).toBe('Andheri station');
    expect(row.vehicleType).toBe('PRIVATE_CAR');
    // Still withheld: no emergency event, so no live position and no plate.
    expect(row.lastLocation).toBeNull();
    expect(row.vehicleNumber).toBeNull();
    expect(row.hasEmergencyEvent).toBe(false);
    expect(out.notAnEmergency).toBe(true);
  });

  test('only a legal-targeting recipient may count escalations, and the flag says so', async () => {
    SafetyEscalation.countDocuments.mockResolvedValue(4);
    const out = await emergencyService.responderDashboard(resp(ROLES.SAFETY_RESPONDER), req);
    expect(out.escalationAccess).toBe(true);
    expect(out.counts.openEscalations).toBe(4);
  });

  test('the open-escalation count matches the shared open-status list, not one status', async () => {
    // Regression. Part 7 gave new records ESCALATION_RECORDED while PENDING stayed
    // valid for older ones. A dashboard filtered on PENDING alone would report
    // "0 open escalations" to a responder who had just recorded one, and a zero
    // on this card reads as reassurance. The query is therefore asserted against
    // the shared list, so the card cannot silently fall behind the enum.
    SafetyEscalation.countDocuments.mockResolvedValue(7);
    await emergencyService.responderDashboard(resp(ROLES.SAFETY_RESPONDER), req);

    const escalationQuery = SafetyEscalation.countDocuments.mock.calls[0][0];
    expect(escalationQuery).toEqual({ status: { $in: SAFETY_ESCALATION_OPEN_STATUSES } });
    expect(escalationQuery.status.$in).toEqual(expect.arrayContaining([SAFETY_ESCALATION_STATUSES.PENDING, SAFETY_ESCALATION_STATUSES.ESCALATION_RECORDED]));
    // Closed outcomes must not be counted as open, or the number stops meaning
    // "still to do".
    for (const closed of [SAFETY_ESCALATION_STATUSES.COMPLETED, SAFETY_ESCALATION_STATUSES.CANCELLED]) {
      expect(escalationQuery.status.$in).not.toContain(closed);
    }
  });

  test('the counts payload carries no identity, no location and no record id', async () => {
    SafeJourney.countDocuments.mockResolvedValue(1);
    EmergencyEvent.countDocuments.mockResolvedValue(1);
    SafetyEscalation.countDocuments.mockResolvedValue(1);
    SafeJourney.find.mockReturnValue(chain([{ _id: 'j1' }]));
    EmergencyEvent.find.mockReturnValue(chain([]));

    const out = await emergencyService.responderDashboard(resp(ROLES.SAFETY_RESPONDER), req);
    const serialised = JSON.stringify(out);

    // An aggregate is not a browse endpoint. No name, no coordinate, no uuid,
    // no ObjectId and no journey/event id may appear anywhere in the payload.
    expect(serialised).not.toMatch(/[0-9a-f]{24}/i);
    expect(serialised).not.toMatch(/-?\d{1,3}\.\d{4,}/);
    expect(Object.keys(out.counts).sort()).toEqual(
      ['activeJourneys', 'activeSos', 'feelUnsafe', 'openEscalations', 'overdueJourneys'].sort()
    );
    expect(Object.keys(out).sort()).toEqual(['asOf', 'counts', 'escalationAccess', 'requiresAttention'].sort());
  });
});

/* ------------------------------------------------------------------ *
 * locationRestricted must be enforced where the location is disclosed.
 *
 * The flag was stored on the event and honoured by the UI, but
 * _serializeEvent only consulted `locationShared`, so a woman who ticked
 * "Restrict location sharing (sensitive environment)" still had her
 * coordinates handed to any responder holding EMERGENCY_VIEW/EMERGENCY_MANAGE.
 * ------------------------------------------------------------------ */
describe('EmergencyService locationRestricted disclosure boundary', () => {
  const LOCATION = { lat: 19.076, lng: 72.8777, accuracy: 30 };
  const owner = () => ownerRole(ROLES.WOMEN_USER);

  beforeEach(() => {
    jest.clearAllMocks();
    EmergencyEvent.findOne.mockReturnValue(null);
    SafeJourney.find.mockReturnValue(chain([]));
    EmergencyEvent.find.mockReturnValue(chain([]));
    EmergencyEvent.countDocuments.mockResolvedValue(0);
    SafeJourney.find.mockReturnValue(chain([]));
  });

  describe('triggerEvent never advertises a shared location on a restricted report', () => {
    test('shareLocation:true + locationRestricted:true stores coordinates but reports locationShared false', async () => {
      const saved = makeEvent({ reportedBy: 'usr-owner' });
      saved.save.mockResolvedValue(saved);
      EmergencyEvent.create.mockResolvedValue(saved);

      await emergencyService.triggerEvent(
        { type: 'SOS', location: LOCATION, shareLocation: true, locationRestricted: true },
        owner(),
        req
      );

      const created = EmergencyEvent.create.mock.calls[0][0];
      // The fix is kept, so the woman retains her own record of the position...
      expect(created.location).toEqual(expect.objectContaining({ lat: LOCATION.lat, lng: LOCATION.lng }));
      // ...but the report must not claim the position was shared, because it was not.
      expect(created.locationShared).toBe(false);
      expect(created.locationSharedAt).toBeUndefined();
      expect(created.privacy).toEqual({ locationRestricted: true });
    });

    test('an unrestricted report still shares as requested (no over-blocking)', async () => {
      const saved = makeEvent({ reportedBy: 'usr-owner' });
      saved.save.mockResolvedValue(saved);
      EmergencyEvent.create.mockResolvedValue(saved);

      await emergencyService.triggerEvent(
        { type: 'SOS', location: LOCATION, shareLocation: true },
        owner(),
        req
      );

      const created = EmergencyEvent.create.mock.calls[0][0];
      expect(created.locationShared).toBe(true);
      expect(created.locationSharedAt).toEqual(expect.any(Date));
      expect(created.privacy).toEqual({ locationRestricted: false });
    });

    test('shareLocation:true with no real fix is still never advertised as shared', async () => {
      const saved = makeEvent({ reportedBy: 'usr-owner' });
      saved.save.mockResolvedValue(saved);
      EmergencyEvent.create.mockResolvedValue(saved);

      await emergencyService.triggerEvent({ type: 'SOS', shareLocation: true }, owner(), req);

      expect(EmergencyEvent.create.mock.calls[0][0].locationShared).toBe(false);
    });
  });

  describe('_serializeEvent withholds a restricted position from non-owners', () => {
    const restricted = () => makeEvent({
      reportedBy: 'usr-owner',
      location: LOCATION,
      locationShared: true,
      privacy: { locationRestricted: true },
    });

    test('SAFETY_RESPONDER with EMERGENCY_MANAGE does not receive the coordinates', () => {
      const out = emergencyService._serializeEvent(restricted(), resp(ROLES.SAFETY_RESPONDER), { locationGranted: true });
      expect(out.location).toBeNull();
    });

    test('SUPER_ADMIN does not receive the coordinates', () => {
      const out = emergencyService._serializeEvent(restricted(), resp(ROLES.SUPER_ADMIN), { locationGranted: true });
      expect(out.location).toBeNull();
    });

    test('INVESTIGATION_OFFICER / AUDITOR do not receive the coordinates', () => {
      expect(emergencyService._serializeEvent(restricted(), resp(ROLES.INVESTIGATION_OFFICER), { locationGranted: true }).location).toBeNull();
      expect(emergencyService._serializeEvent(restricted(), resp(ROLES.AUDITOR), { locationGranted: true }).location).toBeNull();
    });

    test('the reporter still sees the position she submitted', () => {
      const out = emergencyService._serializeEvent(restricted(), owner(), {});
      expect(out.location).toEqual(expect.objectContaining({ lat: LOCATION.lat, lng: LOCATION.lng }));
    });

    test('an unrestricted shared report is still disclosed to authorized responders', () => {
      const open = makeEvent({
        reportedBy: 'usr-owner',
        location: LOCATION,
        locationShared: true,
        privacy: { locationRestricted: false },
      });
      const out = emergencyService._serializeEvent(open, resp(ROLES.SAFETY_RESPONDER), { locationGranted: true });
      expect(out.location).toEqual(expect.objectContaining({ lat: LOCATION.lat, lng: LOCATION.lng }));
    });

    test('a restricted report leaks no coordinates anywhere in the payload', () => {
      const serialised = JSON.stringify(emergencyService._serializeEvent(restricted(), resp(ROLES.SAFETY_RESPONDER), { locationGranted: true }));
      expect(serialised).not.toContain(String(LOCATION.lat));
      expect(serialised).not.toContain(String(LOCATION.lng));
    });
  });

  test('shareLocation() already refused to un-share a restricted report (unchanged)', async () => {
    const event = makeEvent({ reportedBy: 'usr-owner', privacy: { locationRestricted: true } });
    event.save = jest.fn().mockResolvedValue(event);
    EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(event) });

    await expect(
      emergencyService.shareLocation('evt-uuid-1', LOCATION, owner(), req)
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(event.save).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ *
 * GET /emergency/mine — the owner-scoped history endpoint.
 *
 * The SOS screen needs to know "do I already have an open SOS?" but the
 * responder feed it was calling answers 403 for a woman, so the one surface
 * that most needed the answer could never get it.
 * ------------------------------------------------------------------ */
describe('EmergencyService listMyEvents — owner-scoped personal history', () => {
  const own = (over = {}) => makeEvent({ reportedBy: 'usr-owner', ...over });
  const foreign = () => makeEvent({ reportedBy: 'usr-other', eventId: 'evt-someone-else' });

  beforeEach(() => {
    jest.clearAllMocks();
    SafeJourney.find.mockReturnValue(chain([]));
  });

  test('a woman receives her own events', async () => {
    EmergencyEvent.find.mockReturnValue(chain([own()]));
    EmergencyEvent.countDocuments.mockResolvedValue(1);

    const out = await emergencyService.listMyEvents(ownerRole(ROLES.WOMEN_USER), {}, req);

    expect(EmergencyEvent.find).toHaveBeenCalledWith(expect.objectContaining({ reportedBy: 'usr-owner' }));
    expect(out.events).toHaveLength(1);
    expect(out.total).toBe(1);
  });

  test('ownership is part of the query, so no other woman\'s event is ever loaded', async () => {
    EmergencyEvent.find.mockReturnValue(chain([]));
    EmergencyEvent.countDocuments.mockResolvedValue(0);

    await emergencyService.listMyEvents(ownerRole(ROLES.WOMEN_USER), {}, req);

    // The filter is in the query itself; a post-read filter would show up here
    // as an unfiltered find.
    const query = EmergencyEvent.find.mock.calls[0][0];
    expect(query.reportedBy).toBe('usr-owner');
    expect(query).not.toHaveProperty('status');
  });

  test('a non-owner-scoped responder is refused outright', async () => {
    for (const role of [ROLES.SAFETY_RESPONDER, ROLES.SUPER_ADMIN, ROLES.INVESTIGATION_OFFICER, ROLES.AUDITOR]) {
      EmergencyEvent.find.mockClear();
      await expect(emergencyService.listMyEvents(resp(role), {}, req)).rejects.toMatchObject({ statusCode: 403 });
      expect(EmergencyEvent.find).not.toHaveBeenCalled();
    }
  });

  test('an anonymous caller is refused', async () => {
    await expect(emergencyService.listMyEvents({}, {}, req)).rejects.toMatchObject({ statusCode: 401 });
    await expect(emergencyService.listMyEvents(null, {}, req)).rejects.toMatchObject({ statusCode: 401 });
  });

  test('a refused attempt is audited, not silently dropped', async () => {
    await expect(emergencyService.listMyEvents(resp(ROLES.SUPER_ADMIN), {}, req)).rejects.toMatchObject({ statusCode: 403 });
    expect(auditService.logNoWait).toHaveBeenCalledWith(
      SECURITY_EVENTS.UNAUTHORIZED_EMERGENCY_ATTEMPT,
      'usr-resp',
      'EmergencyEvent',
      null,
      expect.objectContaining({ detail: expect.stringContaining('own emergency events') }),
      req
    );
  });

  test('pagination is clamped and echoed back', async () => {
    EmergencyEvent.find.mockReturnValue(chain([]));
    EmergencyEvent.countDocuments.mockResolvedValue(0);

    const out = await emergencyService.listMyEvents(ownerRole(ROLES.WOMEN_USER), { page: '0', limit: '9999' }, req);

    expect(out.pagination.page).toBe(1);
    expect(out.pagination.limit).toBe(100);
  });

  test('a restricted report in her own history discloses no location', async () => {
    EmergencyEvent.find.mockReturnValue(chain([own({
      location: { lat: 19.076, lng: 72.8777, accuracy: 30 },
      locationShared: false,
      privacy: { locationRestricted: true },
    })]));
    EmergencyEvent.countDocuments.mockResolvedValue(1);

    const out = await emergencyService.listMyEvents(ownerRole(ROLES.WOMEN_USER), {}, req);
    expect(out.events[0].location).toBeNull();
    expect(out.events[0].locationShared).toBe(false);
  });

  test('the responder-only feed still refuses a woman', async () => {
    await expect(emergencyService.listEvents({}, {}, ownerRole(ROLES.WOMEN_USER), req))
      .rejects.toMatchObject({ statusCode: 403 });
  });
});
