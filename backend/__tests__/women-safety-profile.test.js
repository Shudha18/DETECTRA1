// Security contract tests for DETECTRA Women Safety Part 1
// (first-time registration + private safety profile).
//
// Style matches emergency.route.contract.test.js: a real express app with the
// real authenticate/requireRole/validate middleware, with the models mocked so
// these tests pin down the HTTP contract and the SECURITY properties without
// writing anything to a database. No production record is ever fabricated.
//
// What is being defended here, in order of how much damage it would do:
//   1. An unprivileged or unrelated role must never read a survivor's profile.
//   2. A client must never be able to choose whose profile it is acting on
//      (no body.userId, no query.userId, no path id).
//   3. A client must never be able to advance onboarding by claiming a step
//      is done when the underlying data does not exist.
//   4. Mobile verification must never be faked, and a code must never be
//      accepted in place of a provider-signed token.
//   5. Public registration must never mint a privileged role.
//   6. The safety status must always be derivable from real stored states.

process.env.JWT_SECRET = 'ci-women-safety-profile-secret';
// Explicitly OFF: these tests assert the honest "not configured" behaviour.
delete process.env.FIREBASE_PHONE_AUTH_ENABLED;

jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
  logNoWait: jest.fn(),
  getLogs: jest.fn().mockResolvedValue({ logs: [], pagination: { total: 0 } }),
  verifyIntegrity: jest.fn().mockResolvedValue({ ok: true }),
}));

jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
}));

jest.mock('../src/models/SafetyProfile', () => {
  const makeProfile = (overrides = {}) => ({
    _id: 'profile-1',
    userId: 'user-WOMEN_USER',
    homeAddress: null,
    profilePhotoUrl: null,
    onboardingStep: 'ACCOUNT',
    onboardingCompletedAt: null,
    phoneVerification: {
      status: 'NOT_STARTED',
      provider: 'NONE',
      verifiedAt: null,
      requestedAt: null,
      attempts: 0,
      lastError: null,
    },
    markModified: jest.fn(),
    save: jest.fn().mockResolvedValue(undefined),
    toSafetyProfileObject() {
      return {
        homeAddress: this.homeAddress,
        profilePhotoUrl: this.profilePhotoUrl,
        onboardingStep: this.onboardingStep,
        onboardingCompletedAt: this.onboardingCompletedAt,
        phoneVerification: { ...this.phoneVerification },
      };
    },
    ...overrides,
  });
  return {
    __esModule: true,
    __makeProfile: makeProfile,
    findOne: jest.fn(),
    create: jest.fn(),
  };
});

jest.mock('../src/models/EmergencyContact', () => ({
  countDocuments: jest.fn(),
  findOne: jest.fn(),
}));

jest.mock('../src/models/SafeJourney', () => ({
  find: jest.fn(),
}));

jest.mock('../src/models/EmergencyEvent', () => ({
  find: jest.fn(),
}));

jest.mock('../src/services/emergency.service', () => ({
  createContact: jest.fn(),
  updateContact: jest.fn(),
  // The home headline asks emergency.service whether a journey is past its
  // expected arrival, so the lateness decision has ONE implementation shared
  // with GET /safe-journeys. Mocked here to the same rule the real service
  // applies: overdue once expectedArrivalAt is in the past.
  describeJourneyAttention: jest.fn((journey) => {
    if (!journey || !journey.expectedArrivalAt) {
      return { attentionLevel: 'ON_TIME', isOverdue: false, overdueMinutes: 0, attentionReason: null, graceEndsAt: null };
    }
    const concluded = ['COMPLETED', 'ABORTED', 'EXPIRED', 'MISSED_CHECK_IN'];
    if (concluded.includes(journey.status)) {
      return { attentionLevel: 'ON_TIME', isOverdue: false, overdueMinutes: 0, attentionReason: null, graceEndsAt: null };
    }
    const overdueMinutes = Math.floor((Date.now() - new Date(journey.expectedArrivalAt).getTime()) / 60000);
    return {
      attentionLevel: overdueMinutes > 0 ? 'LATE' : 'ON_TIME',
      isOverdue: overdueMinutes > 0,
      overdueMinutes: Math.max(0, overdueMinutes),
      attentionReason: overdueMinutes > 0 ? 'EXPECTED_ARRIVAL_PASSED' : null,
      graceEndsAt: null,
    };
  }),
}));

// The registration tests assert the ROUTE contract (what the controller hands
// to auth.service), so the service itself is stubbed. The role-forcing behaviour
// inside auth.service.register is covered by the existing auth tests.
jest.mock('../src/services/auth.service', () => ({
  register: jest.fn(),
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../src/models/User');
const SafetyProfile = require('../src/models/SafetyProfile');
const EmergencyContact = require('../src/models/EmergencyContact');
const SafeJourney = require('../src/models/SafeJourney');
const EmergencyEvent = require('../src/models/EmergencyEvent');
const emergencyService = require('../src/services/emergency.service');
const authService = require('../src/services/auth.service');
const { ROLES, ROLE_PERMISSIONS, HOME_ADDRESS_LINE_MAX } = require('../src/utils/constants');

/** express-validator returns objects, so pull the human messages out. */
const errorText = (res) =>
  (res.body.errors || []).map((e) => e.msg || e.message || String(e)).join(' ');

// A real mongoose Query is BOTH awaitable and chainable, so this stub supports
// `await Model.findOne(...)` and `Model.findOne(...).lean()` alike. Tests that
// stub only one of the two silently pass a truthy wrapper where the code
// expects the document (or null).
const lean = (value) => ({
  then: (r) => Promise.resolve(value).then(r),
  lean: () => ({ exec: () => Promise.resolve(value), then: (r) => Promise.resolve(value).then(r) }),
});

/**
 * A User document query that satisfies BOTH shapes the code uses:
 *   authenticate middleware -> `await User.findById(id).select('+refreshTokens')`
 *   safetyProfile.service   -> `await User.findById(id).lean()`
 */
const userQuery = (doc) => {
  const q = {};
  q.select = jest.fn(() => q);
  q.lean = jest.fn(() => Promise.resolve(doc));
  q.then = (onFulfilled, onRejected) => Promise.resolve(doc).then(onFulfilled, onRejected);
  return q;
};

const userDoc = (id, role) => ({
  _id: id,
  name: 'Asha',
  email: `${id}@example.com`,
  phone: '+919999999999',
  role,
  permissions: ROLE_PERMISSIONS[role] || [],
  isActive: true,
});

/** A query object that satisfies the `.select().sort().limit().lean()` chain. */
const chainable = (rows) => {
  const q = {};
  q.select = jest.fn(() => q);
  q.sort = jest.fn(() => q);
  q.limit = jest.fn(() => q);
  q.lean = jest.fn(() => Promise.resolve(rows));
  return q;
};

describe('Women Safety Part 1: private profile security contract', () => {
  let app;
  let profile;

  const authed = (role, id) => {
    const userId = id || `user-${role}`;
    const token = jwt.sign({ id: userId }, process.env.JWT_SECRET, {
      algorithm: 'HS256',
    });
    User.findById.mockReturnValue(userQuery(userDoc(userId, role)));
    return token;
  };

  beforeAll(() => {
    app = require('../src/app');
  });

  beforeEach(() => {
    jest.clearAllMocks();
    User.findById.mockReset();
    profile = SafetyProfile.__makeProfile();
    SafetyProfile.findOne.mockResolvedValue(profile);
    EmergencyContact.countDocuments.mockResolvedValue(0);
    EmergencyContact.findOne.mockReturnValue(lean(null));
    SafeJourney.find.mockReturnValue(chainable([]));
    EmergencyEvent.find.mockReturnValue(chainable([]));
  });

  afterAll(async () => {
    await mongoose.connection.close();
  });

  /* ------------------------------------------------------------------ *
   * 1. Authentication
   * ------------------------------------------------------------------ */
  describe('authentication envelope', () => {
    test.each([
      ['get', '/api/v1/safety-profile'],
      ['get', '/api/v1/safety-profile/onboarding'],
      ['get', '/api/v1/safety-profile/phone-verification'],
      ['get', '/api/v1/safety-profile/safety-status'],
    ])('%s %s without a token → 401', async (method, path) => {
      const res = await request(app)[method](path);
      expect(res.status).toBe(401);
      expect(res.body.message).toBeTruthy();
      // Nothing should have been read from the database.
      expect(SafetyProfile.findOne).not.toHaveBeenCalled();
    });
  });

  /* ------------------------------------------------------------------ *
   * 2. Role gate — the important one
   * ------------------------------------------------------------------ */
  describe('role gate: the profile is owner-only', () => {
    // Deliberately includes SAFETY_RESPONDER and SUPER_ADMIN. A responder has
    // every safety permission in the platform, and SUPER_ADMIN has no explicit
    // restriction at all, yet neither may read a survivor's home address,
    // mobile number or contacts through this surface.
    test.each([
      ROLES.SAFETY_RESPONDER,
      ROLES.SUPER_ADMIN,
      ROLES.INVESTIGATION_OFFICER,
      ROLES.AUDITOR,
      ROLES.COURT_USER,
      ROLES.LEGAL_OFFICER,
      ROLES.READ_ONLY_OFFICER,
    ])('%s reading the safety profile → 403 and no record is read', async (role) => {
      const token = authed(role);

      const res = await request(app)
        .get('/api/v1/safety-profile')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/insufficient role permissions/i);
      // The refusal happens BEFORE any data access.
      expect(SafetyProfile.findOne).not.toHaveBeenCalled();
    });

    test.each([
      ROLES.SAFETY_RESPONDER,
      ROLES.SUPER_ADMIN,
    ])('%s writing the safety profile → 403', async (role) => {
      const token = authed(role);

      const res = await request(app)
        .put('/api/v1/safety-profile')
        .set('Authorization', `Bearer ${token}`)
        .send({ homeAddress: { addressLine: '1 Attacker Way' } });

      expect(res.status).toBe(403);
      expect(profile.save).not.toHaveBeenCalled();
    });

    test('the service guard itself audits a HIGH severity event and is not role-overridable', async () => {
      // The route gate (requireRole) already fails closed above, so this
      // exercises the service's own defence-in-depth guard directly: it is what
      // protects the surface if it is ever reached by another path.
      const audit = require('../src/services/audit.service');
      const safetyProfileService = require('../src/services/safetyProfile.service');

      await expect(
        safetyProfileService.getMyProfile({ id: 'user-responder', role: ROLES.SAFETY_RESPONDER })
      ).rejects.toMatchObject({ statusCode: 403 });

      expect(audit.logNoWait).toHaveBeenCalledWith(
        'UNAUTHORIZED_SAFETY_PROFILE_ATTEMPT',
        'user-responder',
        'SafetyProfile',
        null,
        expect.objectContaining({ role: ROLES.SAFETY_RESPONDER }),
        null,
        expect.objectContaining({ severity: 'HIGH' })
      );
      expect(SafetyProfile.findOne).not.toHaveBeenCalled();
    });

    test('even SUPER_ADMIN cannot use the service guard, because there is no override', async () => {
      const safetyProfileService = require('../src/services/safetyProfile.service');

      await expect(
        safetyProfileService.getMyProfile({ id: 'user-admin', role: ROLES.SUPER_ADMIN })
      ).rejects.toThrow(/only to the account owner/i);
    });
  });

  /* ------------------------------------------------------------------ *
   * 3. Identity is never client-controlled
   * ------------------------------------------------------------------ */
  describe('identity binding (IDOR)', () => {
    test('WOMEN_USER reading own profile → 200, bound to the token identity', async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ name: 'Asha', email: 'a@b.com', phone: '+919999999999' }) }),
      });
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .get('/api/v1/safety-profile')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      // The lookup is keyed on the token identity, never on anything the client sent.
      expect(SafetyProfile.findOne).toHaveBeenCalledWith({ userId: 'user-asha' });
      expect(res.body.data.fullName).toBe('Asha');
    });

    test('a body.userId pointing at another woman is ignored entirely', async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ name: 'Asha' }) }),
      });
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .put('/api/v1/safety-profile')
        .set('Authorization', `Bearer ${token}`)
        .send({
          userId: 'user-victim',
          homeAddress: { addressLine: '12 Actual Street' },
        });

      expect(res.status).toBe(200);
      // Only the token identity was ever used.
      expect(SafetyProfile.findOne).toHaveBeenCalledWith({ userId: 'user-asha' });
      expect(SafetyProfile.findOne).not.toHaveBeenCalledWith({ userId: 'user-victim' });
      // The record's own owner is never rewritten by a request body.
      expect(profile.userId).not.toBe('user-victim');
    });

    test('a query.userId cannot redirect the read', async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ name: 'Asha' }) }),
      });
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      await request(app)
        .get('/api/v1/safety-profile?userId=user-victim')
        .set('Authorization', `Bearer ${token}`);

      expect(SafetyProfile.findOne).toHaveBeenCalledWith({ userId: 'user-asha' });
    });

    test('the serialized profile never leaks a raw userId to the client', async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ name: 'Asha' }) }),
      });
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .get('/api/v1/safety-profile')
        .set('Authorization', `Bearer ${token}`);

      expect(res.body.data).not.toHaveProperty('userId');
      expect(res.body.data).not.toHaveProperty('_id');
    });
  });

  /* ------------------------------------------------------------------ *
   * 4. Whitelisted writes
   * ------------------------------------------------------------------ */
  describe('whitelisted profile updates', () => {
    beforeEach(() => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ name: 'Asha' }) }),
      });
    });

    test('a photo-only update is accepted (partial update, address not required)', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .put('/api/v1/safety-profile')
        .set('Authorization', `Bearer ${token}`)
        .send({ profilePhotoUrl: 'https://cdn.example.com/asha.jpg' });

      expect(res.status).toBe(200);
      expect(profile.profilePhotoUrl).toBe('https://cdn.example.com/asha.jpg');
    });

    test('an address object with no addressLine → 400', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .put('/api/v1/safety-profile')
        .set('Authorization', `Bearer ${token}`)
        .send({ homeAddress: { city: 'Pune' } });

      expect(res.status).toBe(400);
      expect(errorText(res)).toMatch(/home address is required/i);
    });

    // A long paste is a LENGTH problem, not an invalid address. Telling her to
    // "enter a valid home address" made her retype a perfectly good address.
    test('an over-long address is rejected as too long, not as invalid', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .put('/api/v1/safety-profile')
        .set('Authorization', `Bearer ${token}`)
        .send({ homeAddress: { addressLine: 'A'.repeat(HOME_ADDRESS_LINE_MAX + 1) } });

      expect(res.status).toBe(400);
      // The request validator answers first, so the client gets a field-level
      // error naming the limit rather than the misleading "invalid address".
      expect(errorText(res)).toMatch(new RegExp(`${HOME_ADDRESS_LINE_MAX} characters or fewer`));
      expect(errorText(res)).not.toMatch(/enter a valid home address/i);
      expect(res.body.errors[0].path).toBe('homeAddress.addressLine');
    });

    test('an address of exactly the maximum length is accepted', async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ name: 'Asha' }) }),
      });
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .put('/api/v1/safety-profile')
        .set('Authorization', `Bearer ${token}`)
        .send({ homeAddress: { addressLine: 'A'.repeat(HOME_ADDRESS_LINE_MAX) } });

      expect(res.status).toBe(200);
      expect(profile.homeAddress.addressLine).toHaveLength(HOME_ADDRESS_LINE_MAX);
    });

    test('the validator rejects an over-long address before the service runs', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .post('/api/v1/safety-profile/onboarding/step')
        .set('Authorization', `Bearer ${token}`)
        .send({ step: 'SAFETY_PROFILE', homeAddress: { addressLine: 'A'.repeat(HOME_ADDRESS_LINE_MAX + 1) } });

      expect(res.status).toBe(400);
      expect(errorText(res)).toMatch(new RegExp(`${HOME_ADDRESS_LINE_MAX} characters or fewer`));
    });

    test('the mobile number cannot be changed through this surface', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .put('/api/v1/safety-profile')
        .set('Authorization', `Bearer ${token}`)
        .send({ mobile: '+911234567890' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/account settings/i);
    });

    test('a client cannot set onboardingStep or phoneVerification by writing them', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .put('/api/v1/safety-profile')
        .set('Authorization', `Bearer ${token}`)
        .send({
          homeAddress: { addressLine: '12 Actual Street' },
          onboardingStep: 'READY',
          onboardingCompletedAt: new Date().toISOString(),
          phoneVerification: { status: 'VERIFIED', verifiedAt: new Date().toISOString() },
        });

      expect(res.status).toBe(200);
      // The whitelisted updater ignored every one of those keys.
      expect(profile.onboardingStep).toBe('ACCOUNT');
      expect(profile.onboardingCompletedAt).toBeNull();
      expect(profile.phoneVerification.status).toBe('NOT_STARTED');
    });
  });

  /* ------------------------------------------------------------------ *
   * 5. Onboarding cannot be skipped
   * ------------------------------------------------------------------ */
  describe('onboarding progress is derived, never declared', () => {
    test('a fresh account is sent to the first step it still owes', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .get('/api/v1/safety-profile/onboarding')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.steps).toHaveLength(4);

      // `currentStep` is the step she still has to DO. Holding a token proves
      // the account exists, so the account step is already behind her and the
      // Safety Profile form is what she owes. Reporting "ACCOUNT" here sent her
      // to a screen she had already finished.
      expect(res.body.data.currentStep).toBe('SAFETY_PROFILE');
      expect(res.body.data.completed).toBe(false);
      // ...and the furthest her data reaches is a separate, honest value.
      expect(res.body.data.furthestReachedStep).toBe('ACCOUNT');

      // The frontend renders these labels and states, so both come from the
      // server, and exactly one step is CURRENT.
      res.body.data.steps.forEach((s) => {
        expect(s.label).toBeTruthy();
        expect(['COMPLETE', 'CURRENT', 'UPCOMING']).toContain(s.state);
      });
      const stateOf = (step) =>
        res.body.data.steps.find((s) => s.step === step).state;
      expect(stateOf('ACCOUNT')).toBe('COMPLETE');
      expect(stateOf('SAFETY_PROFILE')).toBe('CURRENT');
      expect(res.body.data.steps.filter((s) => s.state === 'CURRENT')).toHaveLength(1);
    });

    test('posting READY on a fresh account → 400, steps cannot be skipped', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .post('/api/v1/safety-profile/onboarding/step')
        .set('Authorization', `Bearer ${token}`)
        .send({ step: 'READY' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/earlier step/i);
    });

    test('an unknown step value → 400 at the validator', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .post('/api/v1/safety-profile/onboarding/step')
        .set('Authorization', `Bearer ${token}`)
        .send({ step: 'SKIP_TO_THE_END' });

      expect(res.status).toBe(400);
      expect(errorText(res)).toMatch(/unknown onboarding step/i);
    });

    test('EMERGENCY_CONTACT with no contact data → 400, not a silent success', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');
      // Step 3 is only reachable once the address exists, so give the account
      // a real address first; this test is about the missing contact, not order.
      profile.homeAddress = { addressLine: '12 Actual Street', country: 'India' };

      const res = await request(app)
        .post('/api/v1/safety-profile/onboarding/step')
        .set('Authorization', `Bearer ${token}`)
        .send({ step: 'EMERGENCY_CONTACT' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/contact name and mobile number are required/i);
      expect(emergencyService.createContact).not.toHaveBeenCalled();
    });

    test('step 3 before step 2 is rejected as out of order', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .post('/api/v1/safety-profile/onboarding/step')
        .set('Authorization', `Bearer ${token}`)
        .send({ step: 'EMERGENCY_CONTACT', primary: { name: 'Mother', phone: '+919876543210' } });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/earlier step/i);
      expect(emergencyService.createContact).not.toHaveBeenCalled();
    });

    test('saving the address moves her OFF the profile screen', async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ name: 'Asha' }) }),
      });
      const token = authed(ROLES.WOMEN_USER, 'user-asha');
      // The updater writes the address onto the in-memory mock record.
      profile.save.mockImplementation(async () => {
        profile.homeAddress = { addressLine: '12 Actual Street', country: 'India' };
      });

      const res = await request(app)
        .post('/api/v1/safety-profile/onboarding/step')
        .set('Authorization', `Bearer ${token}`)
        .send({ step: 'SAFETY_PROFILE', homeAddress: { addressLine: '12 Actual Street' } });

      expect(res.status).toBe(200);

      // THE REGRESSION THIS LOCKS DOWN. "Save and continue" reported the step it
      // had just completed as the step to continue at, so the response still
      // said SAFETY_PROFILE, the UI re-rendered the very same address form, and
      // the button looked broken even though the save had worked. Completing a
      // step must always hand back the NEXT unfinished one.
      expect(res.body.data.currentStep).toBe('EMERGENCY_CONTACT');
      expect(res.body.data.completed).toBe(false);

      const stateOf = (step) =>
        res.body.data.steps.find((s) => s.step === step).state;
      expect(stateOf('SAFETY_PROFILE')).toBe('COMPLETE');
      expect(stateOf('EMERGENCY_CONTACT')).toBe('CURRENT');
      expect(stateOf('READY')).toBe('UPCOMING');
      // The furthest reached step is reported separately and is NOT "current".
      expect(res.body.data.furthestReachedStep).toBe('SAFETY_PROFILE');
    });

    test('a primary contact is created through the EXISTING emergency service', async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ name: 'Asha' }) }),
      });
      emergencyService.createContact.mockResolvedValue({ contactId: 'contact-1' });
      EmergencyContact.countDocuments.mockResolvedValue(1);
      // No primary yet, so this is the CREATE branch of the upsert. The
      // EmergencyContact reads are: progress-before, the upsert's own lookup,
      // progress-after, then the status report re-derives progress once more.
      EmergencyContact.findOne
        .mockReturnValueOnce(lean(null))
        .mockReturnValueOnce(lean(null))
        .mockReturnValueOnce(lean({ _id: 'm1', contactId: 'contact-1', isPrimary: true }))
        .mockReturnValueOnce(lean({ _id: 'm1', contactId: 'contact-1', isPrimary: true }));
      // Address already saved from step 2, so step 3 completes the profile.
      profile.homeAddress = { addressLine: '12 Actual Street', country: 'India' };

      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .post('/api/v1/safety-profile/onboarding/step')
        .set('Authorization', `Bearer ${token}`)
        .send({
          step: 'EMERGENCY_CONTACT',
          primary: { name: 'Mother', relationship: 'Mother', phone: '+919876543210' },
          consentToShareInEmergency: true,
        });

      expect(res.status).toBe(200);
      // Reuse, not reimplement: single-primary enforcement and normalisation
      // stay in emergency.service.
      expect(emergencyService.createContact).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Mother', isPrimary: true }),
        expect.anything(),
        expect.anything()
      );
      expect(emergencyService.updateContact).not.toHaveBeenCalled();
      expect(res.body.data.completed).toBe(true);
      expect(res.body.data.currentStep).toBe('READY');
    });

    // The bug this pins down: the step used to call createContact
    // unconditionally, so a retried submit (double click, flaky network, a
    // client replaying the request) demoted her primary and inserted a SECOND
    // contact. emergencyContactCount then grew on every retry.
    test('re-submitting the contact step UPDATES her primary instead of duplicating it', async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ name: 'Asha' }) }),
      });
      emergencyService.updateContact.mockResolvedValue({ contactId: 'contact-existing' });
      // A primary already exists (progress-before AND the upsert lookup), so
      // this is the UPDATE branch. The third read is progress-after.
      EmergencyContact.findOne.mockReturnValue(
        lean({ _id: 'mongo-1', contactId: 'contact-existing', isPrimary: true })
      );
      EmergencyContact.countDocuments.mockResolvedValue(1);
      profile.homeAddress = { addressLine: '12 Actual Street', country: 'India' };

      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .post('/api/v1/safety-profile/onboarding/step')
        .set('Authorization', `Bearer ${token}`)
        .send({
          step: 'EMERGENCY_CONTACT',
          primary: { name: 'Mother', relationship: 'Mother', phone: '+919876543210' },
          consentToShareInEmergency: true,
        });

      expect(res.status).toBe(200);
      // updateContact resolves by contactId, NOT by the Mongo _id.
      expect(emergencyService.updateContact).toHaveBeenCalledWith(
        'contact-existing',
        expect.objectContaining({ name: 'Mother', isPrimary: true }),
        expect.anything(),
        expect.anything()
      );
      expect(emergencyService.createContact).not.toHaveBeenCalled();
      expect(res.body.data.emergencyContactCount).toBe(1);
    });

    test('a repeated guardian submit updates that guardian rather than adding another', async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ name: 'Asha' }) }),
      });
      emergencyService.createContact.mockResolvedValue({ contactId: 'contact-guardian' });
      emergencyService.updateContact.mockResolvedValue({ contactId: 'contact-guardian' });
      // Reads in order: progress-before (no contact yet), the primary upsert
      // (nothing to update -> create), the guardian upsert, which DOES find the
      // row from her previous submit and must update it, then progress-after
      // and the status report.
      EmergencyContact.findOne
        .mockReturnValueOnce(lean(null))
        .mockReturnValueOnce(lean(null))
        .mockReturnValueOnce(lean({ _id: 'mongo-2', contactId: 'contact-guardian', isPrimary: false }))
        .mockReturnValueOnce(lean({ _id: 'mongo-1', contactId: 'contact-1', isPrimary: true }))
        .mockReturnValueOnce(lean({ _id: 'mongo-1', contactId: 'contact-1', isPrimary: true }));
      EmergencyContact.countDocuments.mockResolvedValue(2);
      profile.homeAddress = { addressLine: '12 Actual Street', country: 'India' };

      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .post('/api/v1/safety-profile/onboarding/step')
        .set('Authorization', `Bearer ${token}`)
        .send({
          step: 'EMERGENCY_CONTACT',
          primary: { name: 'Mother', relationship: 'Mother', phone: '+919876543210' },
          guardian: { name: 'Father', relationship: 'Father', phone: '+919876543211' },
          consentToShareInEmergency: true,
        });

      expect(res.status).toBe(200);
      expect(emergencyService.updateContact).toHaveBeenCalledWith(
        'contact-guardian',
        expect.objectContaining({ name: 'Father', isPrimary: false }),
        expect.anything(),
        expect.anything()
      );
      expect(res.body.data.emergencyContactCount).toBe(2);
    });

    test('a guardian is never forced on the user (it is optional)', async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ name: 'Asha' }) }),
      });
      emergencyService.createContact.mockResolvedValue({ contactId: 'contact-1' });
      EmergencyContact.countDocuments.mockResolvedValue(1);
      profile.homeAddress = { addressLine: '12 Actual Street', country: 'India' };
      // No contact yet (progress check), none for the upsert to find, then the
      // primary exists because we just created it (progress-after and the
      // status report).
      EmergencyContact.findOne
        .mockReturnValueOnce(lean(null))
        .mockReturnValueOnce(lean(null))
        .mockReturnValueOnce(lean({ _id: 'm1', contactId: 'contact-1', isPrimary: true }))
        .mockReturnValueOnce(lean({ _id: 'm1', contactId: 'contact-1', isPrimary: true }));

      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      await request(app)
        .post('/api/v1/safety-profile/onboarding/step')
        .set('Authorization', `Bearer ${token}`)
        .send({ step: 'EMERGENCY_CONTACT', primary: { name: 'Mother', phone: '+919876543210' } });

      // Exactly one write, and it is the primary. No guardian is invented.
      expect(emergencyService.createContact).toHaveBeenCalledTimes(1);
      expect(emergencyService.createContact).toHaveBeenCalledWith(
        expect.objectContaining({ isPrimary: true }),
        expect.anything(),
        expect.anything()
      );
    });
  });

  /* ------------------------------------------------------------------ *
   * 6. Mobile verification must be real
   * ------------------------------------------------------------------ */
  describe('mobile verification is never faked', () => {
    test('an unconfigured deployment reports REQUIRES_CONFIGURATION, not a fake success', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .get('/api/v1/safety-profile/phone-verification')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.configured).toBe(false);
      expect(res.body.data.status).toBe('REQUIRES_CONFIGURATION');
      expect(res.body.data.reason).toBeTruthy();
    });

    test('start → 503 with an actionable reason, and no OTP is ever returned', async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ phone: '+919999999999' }) }),
      });
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .post('/api/v1/safety-profile/phone-verification/start')
        .set('Authorization', `Bearer ${token}`)
        .send({ phone: '+911111111111' });

      expect(res.status).toBe(503);
      expect(res.body.message).toMatch(/FIREBASE_PHONE_AUTH_ENABLED|Phone sign-in/i);
      // No code, no test numbers, nothing to mistake for a real OTP.
      expect(res.body.data).toBeFalsy();
      // The profile records the honest state rather than PENDING/VERIFIED.
      expect(profile.phoneVerification.status).toBe('REQUIRES_CONFIGURATION');
    });

    test('a client-declared phone in the start body is ignored (number comes from the account)', async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ phone: '+919999999999' }) }),
      });
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      await request(app)
        .post('/api/v1/safety-profile/phone-verification/start')
        .set('Authorization', `Bearer ${token}`)
        .send({ phone: '+911111111111' });

      // Only the account's own number was looked at.
      expect(User.findById).toHaveBeenCalledWith('user-asha');
    });

    test('confirm without a provider-signed token → 503/400, never VERIFIED', async () => {
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({}),
        lean: () => ({ exec: () => Promise.resolve({ phone: '+919999999999' }) }),
      });
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .post('/api/v1/safety-profile/phone-verification/confirm')
        .set('Authorization', `Bearer ${token}`)
        .send({ idToken: 'not-a-real-firebase-token' });

      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(profile.phoneVerification.status).not.toBe('VERIFIED');
    });

    test('an OTP code is not an accepted alternative to a signed token', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .post('/api/v1/safety-profile/phone-verification/confirm')
        .set('Authorization', `Bearer ${token}`)
        .send({ code: '123456', otp: '123456', phone: '+919999999999' });

      // `idToken` is the only accepted proof, so this is a validation failure.
      expect(res.status).toBe(400);
      expect(errorText(res)).toMatch(/verification token is required/i);
    });
  });

  /* ------------------------------------------------------------------ *
   * 7. Safety status must be traceable to real state
   * ------------------------------------------------------------------ */
  describe('derived safety status', () => {
    test('no journey and no emergency → SAFE with an explicit reason', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .get('/api/v1/safety-profile/safety-status')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('SAFE');
      expect(res.body.data.tone).toBe('safe');
      expect(res.body.data.headline).toBeTruthy();
      expect(res.body.data.source.activeJourney).toBeNull();
      expect(res.body.data.source.activeEvent).toBeNull();
    });

    test('a monitored journey → JOURNEY_ACTIVE, and the real journey state is included', async () => {
      SafeJourney.find.mockReturnValue(
        chainable([
          { journeyId: 'journey-1', status: 'ON_TRACK', destination: 'Pune', startedAt: new Date() },
        ])
      );
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .get('/api/v1/safety-profile/safety-status')
        .set('Authorization', `Bearer ${token}`);

      expect(res.body.data.status).toBe('JOURNEY_ACTIVE');
      expect(res.body.data.source.activeJourney).toEqual(
        expect.objectContaining({ journeyId: 'journey-1', status: 'ON_TRACK' })
      );
    });

    test('Part 8 — the home screen gets a real journey, and only her own', async () => {
      // The mobile home screen reads these to show "From -> To, expected arrival,
      // vehicle, live location status". Each one is asserted because a silently
      // absent field on that screen becomes a blank space where a traveller
      // expects to see where she is going.
      SafeJourney.find.mockReturnValue(
        chainable([
          {
            journeyId: 'journey-1',
            status: 'ON_TRACK',
            source: { address: 'Andheri West', mode: 'MANUAL_LOCATION' },
            destination: 'Andheri station',
            vehicleType: 'AUTO_RICKSHAW',
            vehicleNumber: 'MH02 AB 1234',
            expectedArrivalAt: new Date('2026-01-01T19:30:00Z'),
            lastCheckInAt: new Date('2026-01-01T18:55:00Z'),
            nextCheckInAt: new Date('2026-01-01T19:10:00Z'),
            startedAt: new Date('2026-01-01T18:45:00Z'),
          },
        ])
      );
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .get('/api/v1/safety-profile/safety-status')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      const j = res.body.data.source.activeJourney;
      expect(j.source).toEqual({ address: 'Andheri West', mode: 'MANUAL_LOCATION' });
      expect(j.destination).toBe('Andheri station');
      // The label comes from the server's own option list, so this screen cannot
      // say "Auto / Rickshaw" while the start form says AUTO_RICKSHAW.
      expect(j.vehicleType).toBe('AUTO_RICKSHAW');
      expect(j.vehicleLabel).toBe('Auto / Rickshaw');
      expect(j.vehicleNumber).toBe('MH02 AB 1234');
      expect(j.expectedArrivalAt).toBeTruthy();
      // lastCheckInAt is what lets the screen state a fact about live location
      // instead of implying that tracking is running.
      expect(j.lastCheckInAt).toBeTruthy();
    });

    test('a journey with no check-in yet reports it rather than implying live tracking', async () => {
      SafeJourney.find.mockReturnValue(
        chainable([{ journeyId: 'journey-1', status: 'ON_TRACK', destination: 'Pune', startedAt: new Date() }])
      );
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .get('/api/v1/safety-profile/safety-status')
        .set('Authorization', `Bearer ${token}`);

      const j = res.body.data.source.activeJourney;
      // Absent, not invented. The UI renders "No check-in yet" off this.
      expect(j.lastCheckInAt).toBeNull();
      expect(j.vehicleType).toBeNull();
      expect(j.vehicleLabel).toBeNull();
    });

    test('an unknown vehicle type degrades to a neutral label rather than a blank', async () => {
      SafeJourney.find.mockReturnValue(
        chainable([{ journeyId: 'journey-1', status: 'ON_TRACK', vehicleType: 'SOMETHING_NEW', startedAt: new Date() }])
      );
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .get('/api/v1/safety-profile/safety-status')
        .set('Authorization', `Bearer ${token}`);

      expect(res.body.data.source.activeJourney.vehicleLabel).toBe('Something else');
    });

    test('a delayed journey → ATTENTION, not a reassuring SAFE', async () => {
      SafeJourney.find.mockReturnValue(
        chainable([{ journeyId: 'journey-1', status: 'DELAYED', destination: 'Pune', startedAt: new Date() }])
      );
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .get('/api/v1/safety-profile/safety-status')
        .set('Authorization', `Bearer ${token}`);

      expect(res.body.data.status).toBe('ATTENTION');
    });

    test('an active emergency outranks an active journey (SOS_ACTIVE)', async () => {
      EmergencyEvent.find.mockReturnValue(
        chainable([{ eventId: 'evt-1', type: 'SOS', status: 'TRIGGERED', priority: 'HIGH' }])
      );
      SafeJourney.find.mockReturnValue(
        chainable([{ journeyId: 'journey-1', status: 'ON_TRACK', startedAt: new Date() }])
      );
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .get('/api/v1/safety-profile/safety-status')
        .set('Authorization', `Bearer ${token}`);

      expect(res.body.data.status).toBe('SOS_ACTIVE');
      expect(res.body.data.tone).toBe('sos');
      expect(res.body.data.source.activeEvent.status).toBe('TRIGGERED');
    });

    test('a resolved emergency does not keep claiming SOS', async () => {
      EmergencyEvent.find.mockReturnValue(
        chainable([{ eventId: 'evt-1', type: 'SOS', status: 'RESOLVED', priority: 'HIGH' }])
      );
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      const res = await request(app)
        .get('/api/v1/safety-profile/safety-status')
        .set('Authorization', `Bearer ${token}`);

      expect(res.body.data.status).toBe('SAFE');
    });

    test('another woman\'s journey is never counted (query is keyed on the token id)', async () => {
      const token = authed(ROLES.WOMEN_USER, 'user-asha');

      await request(app)
        .get('/api/v1/safety-profile/safety-status')
        .set('Authorization', `Bearer ${token}`);

      expect(SafeJourney.find).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-asha' })
      );
      expect(EmergencyEvent.find).toHaveBeenCalledWith(
        expect.objectContaining({ reportedBy: 'user-asha' })
      );
    });
  });

  /* ------------------------------------------------------------------ *
   * 8. Public registration cannot mint a privileged role
   * ------------------------------------------------------------------ */
  describe('public women-safety registration', () => {
    const valid = {
      name: 'Asha',
      email: 'asha@example.com',
      password: 'password1',
      phone: '+919999999999',
    };

    beforeEach(() => {
      authService.register.mockResolvedValue({
        user: { id: 'new-user', name: 'Asha', role: ROLES.WOMEN_USER },
        accessToken: 'jwt',
      });
    });

    test('a valid registration -> 201 and delegates to the existing auth service', async () => {
      const res = await request(app)
        .post('/api/v1/auth/women-safety/register')
        .send(valid);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(authService.register).toHaveBeenCalledWith(
        expect.objectContaining({ email: valid.email, phone: valid.phone }),
        expect.anything()
      );
    });

    test('a client-supplied role is stripped before the service is reached', async () => {
      const res = await request(app)
        .post('/api/v1/auth/women-safety/register')
        .send({ ...valid, role: 'SUPER_ADMIN' });

      expect(res.status).toBe(201);
      const [forwarded] = authService.register.mock.calls[0];
      // The controller forces `role: undefined`, so a privileged value in the
      // body can never reach account creation.
      expect(forwarded.role).toBeUndefined();
    });

    test('a missing mobile number is rejected (the safety service needs one)', async () => {
      const res = await request(app)
        .post('/api/v1/auth/women-safety/register')
        .send({ name: 'Asha', email: 'asha@example.com', password: 'password1' });

      expect(res.status).toBe(400);
      expect(errorText(res)).toMatch(/mobile number is required/i);
      expect(authService.register).not.toHaveBeenCalled();
    });

    test('a weak password is rejected', async () => {
      const res = await request(app)
        .post('/api/v1/auth/women-safety/register')
        .send({ ...valid, password: 'short' });

      expect(res.status).toBe(400);
      expect(errorText(res)).toMatch(/at least 8 characters/i);
      expect(authService.register).not.toHaveBeenCalled();
    });

    test('an invalid email is rejected', async () => {
      const res = await request(app)
        .post('/api/v1/auth/women-safety/register')
        .send({ ...valid, email: 'not-an-email' });

      expect(res.status).toBe(400);
      expect(authService.register).not.toHaveBeenCalled();
    });

    test('identity-document fields are not part of the contract and are not required', async () => {
      // No document is ever demanded of a first-time user, and none is
      // forwarded into account creation.
      const res = await request(app)
        .post('/api/v1/auth/women-safety/register')
        .send({ ...valid, aadhaarNumber: '1234 5678 9012', governmentId: 'ABC123' });

      expect(res.status).toBe(201);
      const [forwarded] = authService.register.mock.calls[0];
      expect(forwarded).not.toHaveProperty('aadhaarNumber');
      expect(forwarded).not.toHaveProperty('governmentId');
    });
  });
});
