/**
 * Module 11 — Women registration, profile audit and safety escalations.
 *
 * Covers:
 *  - WOMEN_USER self-registration: role is never client-selected, optional phone
 *    is accepted, elevated role requests are rejected with 403.
 *  - updateProfile: disallowed fields can never be self-changed, every real
 *    change is audited with USER_UPDATED and per-field before/after diff.
 *  - SafetyEscalation service: RBAC, duplicate guard, anonymity, location
 *    honesty, linked-case copy-only, legal scoping and audit events.
 */
jest.mock('../src/models/User', () => ({
  findOne: jest.fn(),
  create: jest.fn(),
  findById: jest.fn(),
  findByIdAndUpdate: jest.fn(),
}));

jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
  getLogs: jest.fn().mockResolvedValue({ logs: [], pagination: { total: 0 } }),
}));

jest.mock('../src/models/EmergencyEvent', () => ({
  findOne: jest.fn(),
}));

jest.mock('../src/models/SafetyEscalation', () => ({
  create: jest.fn(),
  findOne: jest.fn(),
  find: jest.fn(),
  countDocuments: jest.fn(),
}));

// Part 7: the escalation service now delegates case creation and legal review
// to the modules that own them, so both are mocked and their calls asserted.
jest.mock('../src/services/case.service', () => ({
  createCase: jest.fn(),
}));

jest.mock('../src/services/legalReview.service', () => ({
  requestLegalReview: jest.fn(),
  approveLegalReview: jest.fn(),
  rejectLegalReview: jest.fn(),
  sendBackLegalReview: jest.fn(),
}));

jest.mock('../src/models/Case', () => ({
  findById: jest.fn(),
}));

// The escalation service links a new case to its safety event through the
// emergency module rather than writing the link itself, so that write path is
// mocked and asserted instead of being duplicated.
jest.mock('../src/services/emergency.service', () => ({
  linkCase: jest.fn().mockResolvedValue({}),
}));

jest.mock('../src/models/SafeJourney', () => ({
  find: jest.fn(),
}));

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-women-tests';
process.env.JWT_EXPIRE = '1h';

const {
  ROLES,
  SECURITY_EVENTS,
  AUDIT_EVENTS,
  SAFETY_ESCALATION_STATUSES,
  SAFETY_ESCALATION_OPEN_STATUSES,
} = require('../src/utils/constants');
// The REAL model, for the schema-level assertions. The module-level mock above
// replaces the same path, so the actual file has to be asked for by name.
const SafetyEscalationModel = jest.requireActual('../src/models/SafetyEscalation');

const User = require('../src/models/User');
const auditService = require('../src/services/audit.service');
const authService = require('../src/services/auth.service');
const EmergencyEvent = require('../src/models/EmergencyEvent');
const SafetyEscalation = require('../src/models/SafetyEscalation');
const SafeJourney = require('../src/models/SafeJourney');
const mongoose = require('mongoose');
const Case = require('../src/models/Case');
const caseService = require('../src/services/case.service');
const legalReviewService = require('../src/services/legalReview.service');
const escalationService = require('../src/services/safetyEscalation.service');
const emergencyService = require('../src/services/emergency.service');

function safeUser(overrides = {}) {
  const base = {
    _id: 'wom-1',
    name: 'Priya Test',
    email: 'priya@example.com',
    phone: '+919800000000',
    role: 'WOMEN_USER',
    permissions: [],
    refreshTokens: [],
    isActive: true,
    mfaEnabled: false,
    save: jest.fn().mockResolvedValue(true),
  };
  const user = { ...base, ...overrides };
  const { password, refreshTokens, mfaSecret, ...safe } = user;
  safe.refreshTokens = refreshTokens;
  user.toSafeObject = () => safe;
  return user;
}

function createMockReq(user = null) {
  return {
    user,
    ip: '127.0.0.1',
    get: jest.fn(() => 'test-agent'),
    headers: {},
    params: {},
    body: {},
    query: {},
  };
}

function responder() { return { id: 'resp-1', role: ROLES.SAFETY_RESPONDER, email: 'resp@detectra.com' }; }
function admin() { return { id: 'super-1', role: ROLES.SUPER_ADMIN, email: 'super@detectra.com' }; }
function legal() { return { id: 'legal-1', role: ROLES.LEGAL_OFFICER, email: 'legal@detectra.com' }; }

// Part 7: acting on an escalation needs BOTH authorities — CASES_CREATE for a
// case, escalation access for the safety record. In this build SAFETY_RESPONDER
// has the second without the first, and INVESTIGATION_OFFICER the first without
// the second, so SUPER_ADMIN is the only role holding both. That is a policy
// seam rather than a bug, and it is asserted in both directions below so it
// cannot drift silently.
const bothAuthorities = () => admin();
function userWith(role) { return { id: 'u-' + role, role, email: role + '@detectra.com' }; }

const EVENT_DOC = {
  _id: 'ev-obj-1',
  eventId: 'event-0001',
  reportedBy: { _id: 'wom-1', name: 'Priya Test', phone: '+919800000000', email: 'priya@example.com' },
  anonymousReport: { isAnonymous: false },
  locationShared: true,
  location: { lat: 28.6139, lng: 77.209, address: 'Connaught Place', accuracy: 12, capturedAt: new Date('2026-01-01T00:00:00Z') },
  caseCreatedId: null,
  relatedJourneys: ['journey-111'],
};

function buildEsc(overrides = {}) {
  const doc = {
    _id: 'esc-obj-1',
    escalationId: 'esc-0001',
    sourceEventId: 'event-0001',
    sourceEventObjectId: 'ev-obj-1',
    target: 'POLICE',
    status: 'PENDING',
    reason: 'Follow-up required on a confirmed SOS.',
    urgency: 'HIGH',
    summary: 'Confirmed SOS needs follow-up',
    womanSnapshot: { name: 'Priya Test', phone: '+919800000000', email: 'priya@example.com' },
    womanRef: 'wom-1',
    location: { lat: 28.6139, lng: 77.209, address: 'Connaught Place', accuracy: 12, mode: 'SHARED_LOCATION', capturedAt: new Date('2026-01-01T00:00:00Z') },
    linkedCaseId: null,
    escalatedBy: 'resp-1',
    statusHistory: [{ status: 'PENDING', changedBy: 'resp-1', at: new Date('2026-01-01T00:00:01Z'), note: 'Escalation created' }],
    createdAt: new Date('2026-01-01T00:00:01Z'),
    updatedAt: new Date('2026-01-01T00:00:01Z'),
    save: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
  doc.toObject = () => doc;
  return doc;
}

const mockEventFind = (doc) => {
  EmergencyEvent.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(doc || null) });
};

beforeEach(() => {
  jest.clearAllMocks();
  SafeJourney.find.mockReturnValue({ select: jest.fn().mockResolvedValue([]) });
});

describe('Module 11: WOMEN_USER self-registration', () => {
  test('register without a role creates a WOMEN_USER (role never client-selected) and audits USER_CREATED', async () => {
    const created = safeUser();
    User.findOne.mockResolvedValue(null);
    User.create.mockResolvedValue(created);

    const result = await authService.register(
      { name: 'Priya Test', email: 'PRIYA@example.com', password: 'strongpass1', phone: '+919800000000' },
      createMockReq(null)
    );

    expect(User.create).toHaveBeenCalledWith(
      expect.objectContaining({ role: ROLES.WOMEN_USER, phone: '+919800000000', email: 'priya@example.com' })
    );
    expect(User.create.mock.calls[0][0].role).toBe(ROLES.WOMEN_USER);
    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.USER_CREATED,
      'wom-1',
      'User',
      'wom-1',
      expect.objectContaining({ email: 'priya@example.com', role: ROLES.WOMEN_USER, method: 'register' }),
      expect.anything()
    );
    expect(result.token).toBeTruthy();
    expect(result.user.role).toBe(ROLES.WOMEN_USER);
  });

  test('requesting an elevated role at public registration is rejected with 403', async () => {
    User.findOne.mockResolvedValue(null);
    await expect(
      authService.register(
        { name: 'X', email: 'x@example.com', password: 'strongpass1', role: ROLES.INVESTIGATION_OFFICER },
        createMockReq(null)
      )
    ).rejects.toMatchObject({ statusCode: 403, message: /provisioned by an administrator/ });
    expect(User.create).not.toHaveBeenCalled();
  });

  test('requesting the WOMEN_USER role explicitly is accepted and clamped to WOMEN_USER', async () => {
    const created = safeUser();
    User.findOne.mockResolvedValue(null);
    User.create.mockResolvedValue(created);
    const result = await authService.register(
      { name: 'Priya Test', email: 'priya@example.com', password: 'strongpass1', role: ROLES.WOMEN_USER },
      createMockReq(null)
    );
    expect(User.create.mock.calls[0][0].role).toBe(ROLES.WOMEN_USER);
    expect(result.user.role).toBe(ROLES.WOMEN_USER);
  });
});

describe('Module 11: profile update audit (minimal, attributable)', () => {
  test('updateProfile strips role/permissions/isActive and audits USER_UPDATED with a per-field diff', async () => {
    const previous = safeUser({ name: 'Priya Old' });
    const updated = safeUser({ name: 'Priya New', phone: '+919911223344' });
    User.findById.mockResolvedValue(previous);
    User.findByIdAndUpdate.mockResolvedValue(updated);

    const result = await authService.updateProfile(
      'wom-1',
      { name: 'Priya New', phone: '+919911223344', role: ROLES.SUPER_ADMIN, permissions: ['admin.manage'] },
      createMockReq(userWith(ROLES.WOMEN_USER))
    );

    const updateArg = User.findByIdAndUpdate.mock.calls[0][1];
    expect(updateArg).not.toHaveProperty('role');
    expect(updateArg).not.toHaveProperty('permissions');
    expect(updateArg).not.toHaveProperty('isActive');
    expect(updateArg.name).toBe('Priya New');

    expect(auditService.log).toHaveBeenCalledWith(
      AUDIT_EVENTS.USER_UPDATED,
      'wom-1',
      'User',
      'wom-1',
      expect.objectContaining({
        changes: {
          name: { before: 'Priya Old', after: 'Priya New' },
          phone: { before: '+919800000000', after: '+919911223344' },
        },
        method: 'self_profile',
      }),
      expect.anything()
    );
    expect(result.name).toBe('Priya New');
  });

  test('updateProfile with no real change does NOT emit an audit diff', async () => {
    const same = safeUser();
    User.findById.mockResolvedValue(same);
    User.findByIdAndUpdate.mockResolvedValue(same);
    await authService.updateProfile('wom-1', {}, createMockReq(userWith(ROLES.WOMEN_USER)));
    expect(auditService.log).not.toHaveBeenCalledWith(AUDIT_EVENTS.USER_UPDATED, expect.anything(), 'User', 'wom-1', expect.anything(), expect.anything());
  });
});

describe('Module 11: safety escalation create (RBAC, identity, honesty)', () => {
  test('SAFETY_RESPONDER creates a POLICE escalation with woman snapshot and shared location, audits POLICE_ESCALATION_CREATED', async () => {
    mockEventFind(EVENT_DOC);
    SafetyEscalation.findOne.mockResolvedValue(null); // no pending duplicate
    SafetyEscalation.create.mockImplementation((data) => buildEsc({
      escalationId: 'esc-abc',
      _id: 'esc-abc',
      sourceEventId: data.sourceEventId,
      target: data.target,
      reason: data.reason,
      summary: data.summary,
      womanSnapshot: data.womanSnapshot,
      location: data.location,
      linkedCaseId: data.linkedCaseId,
      escalatedBy: data.escalatedBy,
      statusHistory: data.statusHistory,
    }));

    const esc = await escalationService.create(
      { sourceEventId: 'event-0001', target: 'POLICE', reason: 'Confirmed SOS requires law-enforcement follow-up.', summary: 'Follow-up needed' },
      responder(),
      createMockReq(responder())
    );

    expect(esc.target).toBe('POLICE');
    expect(esc.escalatedBy).toBe('resp-1');
    expect(esc.womanSnapshot.name).toBe('Priya Test');
    expect(esc.location.mode).toBe('SHARED_LOCATION');
    expect(auditService.log).toHaveBeenCalledWith(
      SECURITY_EVENTS.POLICE_ESCALATION_CREATED,
      'resp-1',
      'SafetyEscalation',
      'esc-abc',
      expect.objectContaining({ sourceEventId: 'event-0001', target: 'POLICE' }),
      expect.anything()
    );
  });

  test('target BOTH audits both POLICE and LEGAL creation events', async () => {
    mockEventFind(EVENT_DOC);
    SafetyEscalation.findOne.mockResolvedValue(null);
    SafetyEscalation.create.mockImplementation((data) => buildEsc({ ...data, _id: 'esc-2' }));
    await escalationService.create(
      { sourceEventId: 'event-0001', target: 'BOTH', reason: 'Confirmed SOS requires both law-enforcement and legal follow-up.' },
      responder(),
      createMockReq(responder())
    );
    const events = auditService.log.mock.calls.map((c) => c[0]);
    expect(events).toContain(SECURITY_EVENTS.POLICE_ESCALATION_CREATED);
    expect(events).toContain(SECURITY_EVENTS.LEGAL_ESCALATION_CREATED);
  });

  test('non-responder roles are rejected with 403 (WOMEN_USER, COURT_USER, AUDITOR, READ_ONLY_OFFICER)', async () => {
    for (const role of [ROLES.WOMEN_USER, ROLES.COURT_USER, ROLES.AUDITOR, ROLES.READ_ONLY_OFFICER, ROLES.INVESTIGATION_OFFICER]) {
      await expect(
        escalationService.create(
          { sourceEventId: 'event-0001', target: 'POLICE', reason: 'A valid-looking reason here.' },
          userWith(role),
          createMockReq(userWith(role))
        )
      ).rejects.toMatchObject({ statusCode: 403 });
    }
    expect(SafetyEscalation.create).not.toHaveBeenCalled();
  });

  test('unknown source event returns 404 and creates nothing', async () => {
    mockEventFind(null);
    await expect(
      escalationService.create(
        { sourceEventId: 'nope', target: 'POLICE', reason: 'A valid-looking reason here.' },
        responder(),
        createMockReq(responder())
      )
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(SafetyEscalation.create).not.toHaveBeenCalled();
  });

  test('a pending duplicate for the same event+target returns 409', async () => {
    mockEventFind(EVENT_DOC);
    SafetyEscalation.findOne.mockResolvedValue(buildEsc());
    await expect(
      escalationService.create(
        { sourceEventId: 'event-0001', target: 'POLICE', reason: 'A valid-looking reason here.' },
        responder(),
        createMockReq(responder())
      )
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(SafetyEscalation.create).not.toHaveBeenCalled();
  });

  test('an anonymous report is never de-anonymized even when includeWomanInfo is requested', async () => {
    mockEventFind({ ...EVENT_DOC, anonymousReport: { isAnonymous: true }, reportedBy: { _id: 'wom-1', name: 'Hidden', email: 'hidden@example.com' } });
    SafetyEscalation.findOne.mockResolvedValue(null);
    let createdData = null;
    SafetyEscalation.create.mockImplementation((data) => { createdData = data; return buildEsc({ ...data, _id: 'esc-anon' }); });

    await escalationService.create(
      { sourceEventId: 'event-0001', target: 'LEGAL_OFFICER', reason: 'A valid-looking reason here.', includeWomanInfo: true },
      responder(),
      createMockReq(responder())
    );
    expect(createdData.womanSnapshot).toBeNull();
    expect(createdData.womanRef).toBeUndefined();
  });

  test('includeLocation:false attaches no location even when the event shared one', async () => {
    mockEventFind(EVENT_DOC);
    SafetyEscalation.findOne.mockResolvedValue(null);
    let createdData = null;
    SafetyEscalation.create.mockImplementation((data) => { createdData = data; return buildEsc({ ...data, _id: 'esc-3' }); });
    await escalationService.create(
      { sourceEventId: 'event-0001', target: 'POLICE', reason: 'A valid-looking reason here.', includeLocation: false },
      responder(),
      createMockReq(responder())
    );
    expect(createdData.location).toBeNull();
  });

  test('an existing case id is copied only — escalation never creates a case', async () => {
    // A real ObjectId, and a case the responder is actually cleared for: the
    // `emergency:` tag is what CASES_VIEW requires from SAFETY_RESPONDER.
    const caseObjectId = new mongoose.Types.ObjectId();
    mockEventFind({ ...EVENT_DOC, caseCreatedId: caseObjectId });
    Case.findById.mockReturnValue({
      lean: jest.fn().mockResolvedValue({ _id: caseObjectId, caseNumber: 'CASE-2026-0001', tags: ['emergency:event-0001'], sensitivity: 'NORMAL' }),
    });
    SafetyEscalation.findOne.mockResolvedValue(null);
    let createdData = null;
    SafetyEscalation.create.mockImplementation((data) => { createdData = data; return buildEsc({ ...data, _id: 'esc-4' }); });
    await escalationService.create(
      { sourceEventId: 'event-0001', target: 'POLICE', reason: 'A valid-looking reason here.' },
      responder(),
      createMockReq(responder())
    );
    expect(String(createdData.linkedCaseId)).toBe(String(caseObjectId));
    // Copying an id is not creating a case.
    expect(caseService.createCase).not.toHaveBeenCalled();
  });

  // ------------------------------------------------------------------
  // PART 7 — the escalation is the only women-safety path that moves a
  // woman's identity out of the emergency module, so who may create one,
  // and for which event, is the security property of this feature.
  // ------------------------------------------------------------------
  describe('Part 7 — escalation is authorized against the SOURCE EVENT, not just the role', () => {
    beforeEach(() => {
      SafetyEscalation.findOne.mockResolvedValue(null);
      SafetyEscalation.create.mockImplementation((data) => buildEsc({ ...data, _id: 'esc-p7' }));
    });

    test('a SAFETY_RESPONDER cannot escalate an event whose case they are not cleared for', async () => {
      const caseObjectId = new mongoose.Types.ObjectId();
      mockEventFind({ ...EVENT_DOC, caseCreatedId: caseObjectId });
      // No `emergency:` tag, and a sensitivity above the responder's clearance:
      // the case system deliberately hides this case from this responder.
      Case.findById.mockReturnValue({
        lean: jest.fn().mockResolvedValue({ _id: caseObjectId, caseNumber: 'CASE-2026-0009', tags: ['unrelated'], sensitivity: 'SECRET' }),
      });

      await expect(
        escalationService.create(
          { sourceEventId: 'event-0001', target: 'POLICE', reason: 'A valid-looking reason here.' },
          responder(),
          createMockReq(responder())
        )
      ).rejects.toMatchObject({ statusCode: 403, message: 'You are not cleared for the case linked to this safety event.' });

      expect(SafetyEscalation.create).not.toHaveBeenCalled();
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.UNAUTHORIZED_SAFETY_ESCALATION_ATTEMPT,
        'resp-1',
        'SafetyEscalation',
        null,
        { detail: expect.stringContaining('no access to the linked case') },
        expect.anything()
      );
    });

    test('a woman cannot escalate her OWN report, let alone pretend to be an officer', async () => {
      const woman = userWith(ROLES.WOMEN_USER, 'wom-1');
      mockEventFind({ ...EVENT_DOC, reportedBy: { _id: 'wom-1', name: 'Priya Test', role: ROLES.WOMEN_USER } });

      for (const pretend of [
        { sourceEventId: 'event-0001', target: 'POLICE', reason: 'Forwarding myself to the police.' },
        // And with the role written into the body, which must be ignored entirely.
        { sourceEventId: 'event-0001', target: 'POLICE', role: 'SAFETY_RESPONDER', escalatedBy: 'resp-1', reason: 'Forwarding myself to the police.' },
      ]) {
        await expect(escalationService.create(pretend, woman, createMockReq(woman))).rejects.toMatchObject({ statusCode: 403 });
      }
      expect(SafetyEscalation.create).not.toHaveBeenCalled();
      // Refused on the role, before a single record is read: there is no path
      // by which a woman's request reaches the database at all.
      expect(EmergencyEvent.findOne).not.toHaveBeenCalled();
    });

    test('a role without EMERGENCY_VIEW is refused before any case lookup', async () => {
      const cold = userWith(ROLES.COURT_USER);
      mockEventFind({ ...EVENT_DOC, caseCreatedId: new mongoose.Types.ObjectId() });

      await expect(
        escalationService.create(
          { sourceEventId: 'event-0001', target: 'POLICE', reason: 'A valid-looking reason here.' },
          cold,
          createMockReq(cold)
        )
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(Case.findById).not.toHaveBeenCalled();
    });

    test('a malformed case reference is a 409, never a CastError 500', async () => {
      mockEventFind({ ...EVENT_DOC, caseCreatedId: 'not-an-object-id' });
      await expect(
        escalationService.create(
          { sourceEventId: 'event-0001', target: 'POLICE', reason: 'A valid-looking reason here.' },
          responder(),
          createMockReq(responder())
        )
      ).rejects.toMatchObject({ statusCode: 409 });
    });
  });

  // ------------------------------------------------------------------
  // PART 7 §2 — the status must not claim a notification that did not
  // happen, and the audit must say so.
  // ------------------------------------------------------------------
  describe('Part 7 — honest status, honest audit', () => {
    beforeEach(() => {
      mockEventFind(EVENT_DOC);
      SafetyEscalation.findOne.mockResolvedValue(null);
    });

    test('a new escalation is ESCALATION_RECORDED, never "notified"', async () => {
      let createdData = null;
      SafetyEscalation.create.mockImplementation((data) => { createdData = data; return buildEsc({ ...data, _id: 'esc-p7' }); });

      await escalationService.create(
        { sourceEventId: 'event-0001', target: 'POLICE', reason: 'A valid-looking reason here.' },
        responder(),
        createMockReq(responder())
      );

      expect(createdData.status).toBe(SAFETY_ESCALATION_STATUSES.ESCALATION_RECORDED);
      expect(String(createdData.status)).not.toMatch(/NOTIFIED|NOTIFICATION|DISPATCHED|SENT/i);
      expect(createdData.statusHistory[0].note).toMatch(/No external system notified/);
    });

    test('every escalation is audited once generically, plus its target-specific line', async () => {
      SafetyEscalation.create.mockImplementation((data) => buildEsc({ ...data, _id: 'esc-p7' }));

      await escalationService.create(
        { sourceEventId: 'event-0001', target: 'BOTH', reason: 'A valid-looking reason here.' },
        responder(),
        createMockReq(responder())
      );

      const events = auditService.log.mock.calls.map((c) => c[0]);
      expect(events).toContain(SECURITY_EVENTS.ESCALATION_CREATED);
      expect(events).toContain(SECURITY_EVENTS.POLICE_ESCALATION_CREATED);
      expect(events).toContain(SECURITY_EVENTS.LEGAL_ESCALATION_CREATED);
      // The generic line states the delivery truth for the auditor.
      const generic = auditService.log.mock.calls.find((c) => c[0] === SECURITY_EVENTS.ESCALATION_CREATED);
      expect(generic[4]).toEqual(expect.objectContaining({ externalNotificationSent: false, recordedStatus: 'ESCALATION_RECORDED' }));
    });

    test('a POLICE escalation is described in the model as a record, not a notification', () => {
      const doc = new SafetyEscalationModel({ sourceEventId: 'e-1', target: 'POLICE', reason: 'x' });
      expect(doc.status).toBe('ESCALATION_RECORDED');
      expect(doc.externalNotification.sent).toBe(false);
      expect(doc.externalNotification.channel).toBeNull();
      expect(doc.externalNotification.statement).toMatch(/No police, court or legal system has been contacted/);
      // The field that would let a future integration claim delivery is
      // immutable, so it cannot be flipped by a normal update.
      expect(SafetyEscalationModel.schema.path('externalNotification.sent').options.immutable).toBe(true);
    });
  });

  // ------------------------------------------------------------------
  // PART 7 §4 — a case may be opened FROM an escalation, by someone who
  // already holds the authority, without copying the safety record.
  // ------------------------------------------------------------------
  describe('Part 7 — investigation case creation from an escalation', () => {
    const escalationDoc = (over = {}) => ({
      escalationId: 'esc-0001',
      _id: 'esc-obj-1',
      target: 'POLICE',
      status: 'ESCALATION_RECORDED',
      sourceEventId: 'event-0001',
      sourceEventObjectId: new mongoose.Types.ObjectId(),
      linkedCaseId: null,
      statusHistory: [],
      urgency: 'HIGH',
      save: jest.fn(),
      toObject() { return { escalationId: this.escalationId, target: this.target, linkedCaseId: this.linkedCaseId }; },
      ...over,
    });

    beforeEach(() => {
      SafetyEscalation.findOne.mockReturnValue({
        populate: jest.fn().mockReturnThis(),
        then: (fn) => Promise.resolve(escalationDoc()).then(fn),
      });
      caseService.createCase.mockResolvedValue({ _id: 'case-obj-1', caseNumber: 'CASE-2026-0042' });
    });


    test('a SAFETY_RESPONDER is refused: opening an investigation is not a responder power', async () => {
      await expect(
        escalationService.createCaseFromEscalation('esc-0001', {}, responder(), createMockReq(responder()))
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(caseService.createCase).not.toHaveBeenCalled();
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.UNAUTHORIZED_SAFETY_ESCALATION_ATTEMPT,
        'resp-1',
        'SafetyEscalation',
        null,
        { detail: expect.stringContaining('missing CASES_CREATE') },
        expect.anything()
      );
    });

    test('an authorized officer opens the case, and no safety data is copied into it', async () => {
      const investigator = bothAuthorities();
      const out = await escalationService.createCaseFromEscalation('esc-0001', {}, investigator, createMockReq(investigator));

      const passed = caseService.createCase.mock.calls[0][0];
      const serialised = JSON.stringify(passed);

      expect(caseService.createCase).toHaveBeenCalledTimes(1);
      expect(out.createdFromEscalation).toBe(true);
      expect(out.safetyRecordCopied).toBe(false);
      // Nothing identifying and nothing positional crosses into the case.
      expect(serialised).not.toContain('Priya Test');
      expect(serialised).not.toContain('+919800000000');
      expect(serialised).not.toContain('priya@example.com');
      expect(serialised).not.toMatch(/28\.6139|77\.209/);
      expect(serialised).not.toContain('Connaught Place');
      // It is still traceable, through references rather than a copy.
      expect(serialised).toContain('esc-0001');
      expect(serialised).toContain('event-0001');
      // The tag a responder needs to keep CASES_VIEW on the case it raised.
      expect(passed.tags).toEqual(expect.arrayContaining(['emergency:event-0001']));
    });

    test('the new case is linked to the safety event and audited as CASE_CREATED_FROM_SAFETY', async () => {
      const investigator = bothAuthorities();
      await escalationService.createCaseFromEscalation('esc-0001', {}, investigator, createMockReq(investigator));

      // The link goes through the emergency module's own implementation, so the
      // event↔case relationship has exactly one writer.
      expect(emergencyService.linkCase).toHaveBeenCalledWith(
        'event-0001',
        'case-obj-1',
        expect.objectContaining({ id: 'super-1' }),
        expect.anything()
      );
      // linkCase is mocked here, so its own EMERGENCY_CASE_CREATED line does not
      // fire in this test; the delegation is what is being asserted. The two
      // audit lines this action really produces are: EMERGENCY_CASE_CREATED from
      // the emergency module, and CASE_CREATED_FROM_SAFETY recorded below.
      expect(auditService.log).toHaveBeenCalledWith(
        SECURITY_EVENTS.CASE_CREATED_FROM_SAFETY,
        'super-1',
        'Case',
        'case-obj-1',
        expect.objectContaining({ safetyRecordCopied: false, copiedFields: [], escalationId: 'esc-0001' }),
        expect.anything()
      );
    });

    test('an already-linked escalation cannot open a second case', async () => {
      SafetyEscalation.findOne.mockReturnValue({
        populate: jest.fn().mockReturnThis(),
        then: (fn) => Promise.resolve(escalationDoc({ linkedCaseId: 'case-already' })).then(fn),
      });
      const investigator = bothAuthorities();
      await expect(
        escalationService.createCaseFromEscalation('esc-0001', {}, investigator, createMockReq(investigator))
      ).rejects.toMatchObject({ statusCode: 409 });
      expect(caseService.createCase).not.toHaveBeenCalled();
    });

    test('a legal-only escalation cannot open an investigation case', async () => {
      SafetyEscalation.findOne.mockReturnValue({
        populate: jest.fn().mockReturnThis(),
        then: (fn) => Promise.resolve(escalationDoc({ target: 'LEGAL_OFFICER' })).then(fn),
      });
      const investigator = bothAuthorities();
      await expect(
        escalationService.createCaseFromEscalation('esc-0001', {}, investigator, createMockReq(investigator))
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(caseService.createCase).not.toHaveBeenCalled();
    });

    test('an INVESTIGATION_OFFICER is refused: case authority alone is not clearance for the safety record', async () => {
      // The mirror image of the responder refusal, and the reason this feature
      // cannot be "just enabled" for investigators: opening a case is allowed,
      // reading the escalation behind it is not.
      const investigator = userWith(ROLES.INVESTIGATION_OFFICER, 'io-1');
      await expect(
        escalationService.createCaseFromEscalation('esc-0001', {}, investigator, createMockReq(investigator))
      ).rejects.toMatchObject({ statusCode: 403, message: 'You do not have access to this safety escalation.' });
      expect(caseService.createCase).not.toHaveBeenCalled();
    });
  });

  // ------------------------------------------------------------------
  // PART 7 §3 — legal assessment stays with the Legal Officer and happens
  // on a case through the EXISTING workflow.
  // ------------------------------------------------------------------
  describe('Part 7 — the forward-queue filter', () => {
    // The responder view defaults to "still to do". Naming the two open statuses
    // in a filter would be a second place to forget a status, and the failure
    // would be a responder staring at an empty queue that is not empty.
    // A chainable empty cursor, so the assertion below is about the QUERY the
    // service built and nothing else.
    let populateCalls = 0;
    const emptyCursor = {
      sort: () => emptyCursor,
      skip: () => emptyCursor,
      limit: () => emptyCursor,
      // The chain is populated twice, so the cursor is handed back the first
      // time and awaited the second.
      populate: () => (++populateCalls === 2 ? Promise.resolve([]) : emptyCursor),
    };
    beforeEach(() => {
      populateCalls = 0;
      SafetyEscalation.find.mockReturnValue(emptyCursor);
      SafetyEscalation.countDocuments.mockResolvedValue(0);
    });

    test('status=OPEN matches every open status, not one of them', async () => {
      await escalationService.list({ status: 'OPEN' }, {}, responder(), createMockReq(responder()));
      expect(SafetyEscalation.find.mock.calls[0][0]).toEqual({ status: { $in: SAFETY_ESCALATION_OPEN_STATUSES } });
    });

    test('an exact status still works, and an unknown one is a 400', async () => {
      await escalationService.list({ status: 'COMPLETED' }, {}, responder(), createMockReq(responder()));
      expect(SafetyEscalation.find.mock.calls[0][0]).toEqual({ status: 'COMPLETED' });

      await expect(
        escalationService.list({ status: 'MOST_URGENT' }, {}, responder(), createMockReq(responder()))
      ).rejects.toMatchObject({ statusCode: 400 });
    });
  });

  describe('Part 7 — legal handoff uses the existing legal review workflow', () => {
    const withCase = (over = {}) => ({
      escalationId: 'esc-0001',
      _id: 'esc-obj-1',
      target: 'LEGAL_OFFICER',
      status: 'ESCALATION_RECORDED',
      sourceEventId: 'event-0001',
      linkedCaseId: 'case-obj-1',
      statusHistory: [],
      save: jest.fn(),
      toObject() { return { escalationId: this.escalationId, target: this.target, linkedCaseId: this.linkedCaseId }; },
      ...over,
    });

    test('a legal-targeted escalation with no case is refused: a legal conclusion needs a case', async () => {
      SafetyEscalation.findOne.mockReturnValue({
        populate: jest.fn().mockReturnThis(),
        then: (fn) => Promise.resolve(withCase({ linkedCaseId: null })).then(fn),
      });
      const investigator = bothAuthorities();
      await expect(
        escalationService.requestLegalReviewForEscalation('esc-0001', { reason: 'Needs a legal view.' }, investigator, createMockReq(investigator))
      ).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/Legal assessment happens on a case/) });
      expect(legalReviewService.requestLegalReview).not.toHaveBeenCalled();
    });

    test('the request is delegated to legalReview.service, which makes its own decision', async () => {
      SafetyEscalation.findOne.mockReturnValue({
        populate: jest.fn().mockReturnThis(),
        then: (fn) => Promise.resolve(withCase()).then(fn),
      });
      legalReviewService.requestLegalReview.mockResolvedValue({ legalReviewRequired: true, round: 1 });

      const investigator = bothAuthorities();
      const out = await escalationService.requestLegalReviewForEscalation(
        'esc-0001',
        { reason: 'Stalking pattern needs a legal view.' },
        investigator,
        createMockReq(investigator)
      );

      expect(legalReviewService.requestLegalReview).toHaveBeenCalledWith(
        'case-obj-1',
        expect.objectContaining({ id: 'super-1' }),
        expect.anything(),
        { reason: 'Stalking pattern needs a legal view.' }
      );
      // No conclusion is manufactured here.
      expect(out.legalReviewRequested).toBe(true);
      expect(out.legalConclusionRecorded).toBe(false);
      expect(legalReviewService.approveLegalReview).not.toHaveBeenCalled();
    });

    test('an escalation not addressed to legal cannot start a legal review', async () => {
      SafetyEscalation.findOne.mockReturnValue({
        populate: jest.fn().mockReturnThis(),
        then: (fn) => Promise.resolve(withCase({ target: 'POLICE' })).then(fn),
      });
      const investigator = bothAuthorities();
      await expect(
        escalationService.requestLegalReviewForEscalation('esc-0001', { reason: 'x' }, investigator, createMockReq(investigator))
      ).rejects.toMatchObject({ statusCode: 400 });
      expect(legalReviewService.requestLegalReview).not.toHaveBeenCalled();
    });

    test('capabilities tell the UI what is possible, so no control is offered that the server will refuse', () => {
      const investigator = bothAuthorities();
      const withCaseCaps = escalationService._capabilities(investigator, withCase());
      expect(withCaseCaps.canOpenCase).toBe(false); // already linked
      expect(withCaseCaps.hasLinkedCase).toBe(true);

      const noCase = escalationService._capabilities(investigator, withCase({ target: 'POLICE', linkedCaseId: null }));
      expect(noCase.canOpenCase).toBe(true);

      const responderCaps = escalationService._capabilities(responder(), noCase);
      expect(responderCaps.canOpenCase).toBe(false);
      expect(responderCaps.caseCreationUnavailableReason).toMatch(/cannot open an investigation case/i);
      expect(responderCaps.legalReviewUnavailableReason).toMatch(/No case is linked yet/i);
    });
  });
});

describe('Module 11: escalation list scoping', () => {
  const chain = (rows, count) => {
  const populated = {
    populate: jest.fn((field, sel) => populated),
    then: (resolve) => resolve(rows),
  };
  return {
    sort: jest.fn(() => ({
      skip: jest.fn(() => ({
        limit: jest.fn(() => populated),
      })),
    })),
    countDocuments: jest.fn().mockResolvedValue(count),
  };
};

  // The escalation half of the Part 6 role matrix, over every role in the
  // system: who may forward a woman to the police, and who may read the list.
  test('the full role matrix: only responders create, only responders and legal see', async () => {
    const EVERY_ROLE = [
      ROLES.SAFETY_RESPONDER,
      ROLES.SUPER_ADMIN,
      ROLES.LEGAL_OFFICER,
      ROLES.SENIOR_OFFICER,
      ROLES.SUPER_OFFICER,
      ROLES.INVESTIGATION_OFFICER,
      ROLES.FORENSIC_OFFICER,
      ROLES.COURT_USER,
      ROLES.AUDITOR,
      ROLES.READ_ONLY_OFFICER,
      ROLES.WOMEN_USER,
    ];
    const CAN_CREATE = [ROLES.SAFETY_RESPONDER, ROLES.SUPER_ADMIN];
    const CAN_LIST = [ROLES.SAFETY_RESPONDER, ROLES.SUPER_ADMIN, ROLES.LEGAL_OFFICER];

    for (const role of EVERY_ROLE) {
      const user = userWith(role);
      const req = createMockReq(user);

      if (CAN_CREATE.includes(role)) {
        mockEventFind(EVENT_DOC);
        SafetyEscalation.findOne.mockResolvedValue(null);
        SafetyEscalation.create.mockImplementation((data) => buildEsc({ escalationId: 'esc-matrix', ...data }));
        await expect(
          escalationService.create({ sourceEventId: 'event-0001', target: 'BOTH', reason: 'A valid-looking reason.' }, user, req)
        ).resolves.toBeTruthy();
      } else {
        await expect(
          escalationService.create({ sourceEventId: 'event-0001', target: 'BOTH', reason: 'A valid-looking reason.' }, user, req)
        ).rejects.toMatchObject({ statusCode: 403 });
      }

      if (CAN_LIST.includes(role)) {
        SafetyEscalation.find.mockReturnValue(chain([], 0));
        await expect(escalationService.list({}, { page: 1, limit: 20 }, user, req)).resolves.toBeTruthy();
      } else {
        await expect(escalationService.list({}, { page: 1, limit: 20 }, user, req)).rejects.toMatchObject({ statusCode: 403 });
      }
    }
  });

  test('LEGAL_OFFICER list is forced to legal/both targets', async () => {
    SafetyEscalation.find.mockReturnValue(chain([buildEsc()], 1));
    await escalationService.list({ status: 'PENDING' }, { page: 1, limit: 20 }, legal(), createMockReq(legal()));
    const query = SafetyEscalation.find.mock.calls[0][0];
    expect(query.target).toEqual({ $in: ['LEGAL_OFFICER', 'BOTH'] });
  });

  test('SAFETY_RESPONDER list is not restricted to a single target when none requested', async () => {
    SafetyEscalation.find.mockReturnValue(chain([buildEsc()], 1));
    await escalationService.list({}, { page: 1, limit: 20 }, responder(), createMockReq(responder()));
    const query = SafetyEscalation.find.mock.calls[0][0];
    expect(query.target).toBeUndefined();
  });

  test('roles without escalation access get 403 on list', async () => {
    for (const role of [ROLES.WOMEN_USER, ROLES.COURT_USER, ROLES.AUDITOR, ROLES.READ_ONLY_OFFICER, ROLES.INVESTIGATION_OFFICER]) {
      await expect(
        escalationService.list({}, { page: 1, limit: 20 }, userWith(role), createMockReq(userWith(role)))
      ).rejects.toMatchObject({ statusCode: 403 });
    }
    expect(SafetyEscalation.find).not.toHaveBeenCalled();
  });
});

function viewChain(esc) {
  const chain = {
    populate: jest.fn((field, sel) => chain),
    then: (resolve) => resolve(esc),
  };
  return chain;
}

describe('Module 11: escalation view audits and RBAC', () => {
  test('viewing by a responder audits SAFETY_ESCALATION_VIEWED', async () => {
    const esc = buildEsc();
    SafetyEscalation.findOne.mockReturnValue(viewChain(esc));
    await escalationService.getOne('esc-0001', responder(), createMockReq(responder()));
    expect(auditService.log).toHaveBeenCalledWith(
      SECURITY_EVENTS.SAFETY_ESCALATION_VIEWED,
      'resp-1',
      'SafetyEscalation',
      'esc-obj-1',
      expect.objectContaining({ escalationId: 'esc-0001', sourceEventId: 'event-0001' }),
      expect.anything()
    );
  });

  test('WOMEN_USER/COURT_USER cannot view an escalation (403)', async () => {
    SafetyEscalation.findOne.mockReturnValue(viewChain(buildEsc()));
    for (const role of [ROLES.WOMEN_USER, ROLES.COURT_USER, ROLES.AUDITOR]) {
      await expect(
        escalationService.getOne('esc-0001', userWith(role), createMockReq(userWith(role)))
      ).rejects.toMatchObject({ statusCode: 403 });
    }
  });

  test('a LEGAL_OFFICER cannot view a POLICE-only escalation (403)', async () => {
    SafetyEscalation.findOne.mockReturnValue(viewChain(buildEsc({ target: 'POLICE' })));
    await expect(
      escalationService.getOne('esc-0001', legal(), createMockReq(legal()))
    ).rejects.toMatchObject({ statusCode: 403 });
    // A view that is denied must not be recorded as a successful VIEWED audit.
    expect(auditService.log).not.toHaveBeenCalledWith(SECURITY_EVENTS.SAFETY_ESCALATION_VIEWED, expect.anything(), 'SafetyEscalation', 'esc-obj-1', expect.anything(), expect.anything());
  });
});

describe('Module 11: escalation resolve + cancel (transitions + audit)', () => {
  test('legal resolves a legal/both escalation → COMPLETED + SAFETY_ESCALATION_COMPLETED audit', async () => {
    const esc = buildEsc({ target: 'BOTH' });
    SafetyEscalation.findOne.mockResolvedValue(esc);
    esc.save.mockResolvedValue(true);
    const result = await escalationService.resolve('esc-0001', { note: 'Legal review complete.' }, legal(), createMockReq(legal()));
    expect(result.status).toBe('COMPLETED');
    expect(result.resolvedBy).toBe('legal-1');
    expect(result.resolveNote).toBe('Legal review complete.');
    expect(auditService.log).toHaveBeenCalledWith(
      SECURITY_EVENTS.SAFETY_ESCALATION_COMPLETED,
      'legal-1',
      'SafetyEscalation',
      'esc-obj-1',
      expect.objectContaining({ resolvedByRole: ROLES.LEGAL_OFFICER }),
      expect.anything()
    );
  });

  test('cancelling a completed escalation is an invalid transition (400)', async () => {
    const esc = buildEsc({ status: 'COMPLETED' });
    SafetyEscalation.findOne.mockResolvedValue(esc);
    await expect(
      escalationService.resolve('esc-0001', {}, responder(), createMockReq(responder()))
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('only responder/SUPER_ADMIN can cancel; legal cancel is 403', async () => {
    const esc = buildEsc({ target: 'BOTH' });
    SafetyEscalation.findOne.mockResolvedValue(esc);
    esc.save.mockResolvedValue(true);

    const cancelled = await escalationService.cancel('esc-0001', 'No longer required.', responder(), createMockReq(responder()));
    expect(cancelled.status).toBe('CANCELLED');
    expect(auditService.log).toHaveBeenCalledWith(SECURITY_EVENTS.SAFETY_ESCALATION_CANCELLED, 'resp-1', 'SafetyEscalation', 'esc-obj-1', expect.anything(), expect.anything());

    jest.clearAllMocks();
    SafetyEscalation.findOne.mockResolvedValue(buildEsc({ target: 'BOTH' }));
    await expect(
      escalationService.cancel('esc-0001', 'nope', legal(), createMockReq(legal()))
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('Module 11: new constants expose the escalation event set', () => {
  test('all four lifecycle escalation events are registered as emergency-category security events', () => {
    const constants = require('../src/utils/constants');
    const names = constants.SECURITY_EVENTS;
    expect(names.POLICE_ESCALATION_CREATED).toBeDefined();
    expect(names.LEGAL_ESCALATION_CREATED).toBeDefined();
    expect(names.SAFETY_ESCALATION_COMPLETED).toBeDefined();
    expect(names.SAFETY_ESCALATION_CANCELLED).toBeDefined();
    expect(names.SAFETY_ESCALATION_VIEWED).toBeDefined();
    expect(constants.CATEGORY_BY_EVENT[names.POLICE_ESCALATION_CREATED]).toBe('EMERGENCY');
    expect(constants.SEVERITY_BY_EVENT[names.LEGAL_ESCALATION_CREATED]).toBe('HIGH');
  });

  test('FEEL_UNSAFE_REASONS is a controlled enum with UNSPECIFIED default', () => {
    const constants = require('../src/utils/constants');
    expect(constants.FEEL_UNSAFE_REASONS.UNSPECIFIED).toBe('UNSPECIFIED');
    expect(constants.FEEL_UNSAFE_REASONS).toHaveProperty('FOLLOWED');
    expect(constants.FEEL_UNSAFE_REASONS).toHaveProperty('HEALTH_EMERGENCY');
    expect(constants.SAFETY_ESCALATION_TARGETS).toEqual({ POLICE: 'POLICE', LEGAL_OFFICER: 'LEGAL_OFFICER', BOTH: 'BOTH' });
  });
});