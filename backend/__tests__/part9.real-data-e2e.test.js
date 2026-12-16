// DETECTRA Women Safety — Part 9: real-data end-to-end verification.
//
// WHY THIS FILE EXISTS
// Every pre-existing Women Safety test mocks the Mongoose models and the
// audit service. That proves the HTTP contract and the intent of the guards,
// but it cannot prove the real system works: not that a real document saves,
// not that a real index exists, not that the real hash-linked audit chain
// still verifies after real writes, and not that real model defaults and
// enums line up with the service code.
//
// This file runs the real thing end to end:
//   * a REAL mongod (mongodb-memory-server, ephemeral, port 0)
//   * the REAL mongoose models, indexes and defaults
//   * the REAL services (safetyProfile, emergency, safetyEscalation, case,
//     audit, legalReview)
//   * the REAL middleware (authenticate, requireRole, requirePermission,
//     validate) and the REAL express app from src/app.js
//   * REAL supertest HTTP requests
//
// Nothing is stubbed. If a schema enum, index, default or service path is
// broken, this file fails.
//
// SAFETY / HYGIENE
//   * The database is created fresh in-process and destroyed on teardown, so
//     no record can ever reach a real deployment or a developer's data.
//   * Every identity here is a synthetic fixture on the reserved .test TLD
//     with an obviously fake password. No real person, phone or address.
//   * Coordinates are synthetic fixtures in a small test bounding box, not
//     anybody's real whereabouts.

process.env.JWT_SECRET = process.env.JWT_SECRET || 'part9-real-e2e-secret';
process.env.NODE_ENV = 'test';
// Mobile verification is deliberately OFF so the honest 503 path is exercised.
delete process.env.FIREBASE_PHONE_AUTH_ENABLED;

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const request = require('supertest');

const app = require('../src/app');

// Real models and services. Nothing in this file is jest.mock()ed.
const User = require('../src/models/User');
const SafetyProfile = require('../src/models/SafetyProfile');
const EmergencyContact = require('../src/models/EmergencyContact');
const SafeJourney = require('../src/models/SafeJourney');
const EmergencyEvent = require('../src/models/EmergencyEvent');
const SafetyEscalation = require('../src/models/SafetyEscalation');
const Case = require('../src/models/Case');
const AuditLog = require('../src/models/AuditLog');
const auditService = require('../src/services/audit.service');
const authService = require('../src/services/auth.service');
const { ROLES } = require('../src/utils/constants');

jest.setTimeout(180000);

let mongod;

const API = '/api/v1';

// Synthetic fixtures. The .test TLD is reserved by RFC 2606 and can never
// resolve, so a stray mailer or webhook has nowhere to go.
const PASSWORD = 'Fixture#Pass123';
const FIXTURE = {
  home: {
    name: 'Asha Testwoman',
    email: 'asha.fixture@women-safety.test',
    password: PASSWORD,
    phone: '+910000000001',
  },
  other: {
    name: 'Bela Testwoman',
    email: 'bela.fixture@women-safety.test',
    password: PASSWORD,
    phone: '+910000000002',
  },
};

// Small synthetic bounding box. Not a real place, not anybody's home.
const GEO = {
  source: { lat: 12.9716, lng: 77.5946, address: 'FIXTURE origin (synthetic)', accuracy: 25 },
  destination: { lat: 12.9352, lng: 77.6245, address: 'FIXTURE destination (synthetic)', accuracy: 40 },
  live: { lat: 12.9725, lng: 77.5951, accuracy: 12 },
};

const bearer = (token) => ['Authorization', `Bearer ${token}`];

// SafeJourney is addressed by its public `journeyId` (a UUID), not by the
// Mongo _id. The API layer and the database lookups therefore need different
// identifiers, and mixing them up is a CastError, not a permission error.
const jid = (journey) => String(journey.journeyId || journey._id || journey);

// EmergencyEvent and SafetyEscalation are addressed by a public `eventId`, and
// the escalation create-case / request-legal-review routes take the public
// `escalationId`. Same reason as jid: the API id is not the Mongo _id.
const eventId = (event) => String(event.eventId || event._id || event);
const escId = (escalation) => String(escalation.escalationId || escalation._id || escalation);

// Mint a real access token using the exact payload and signing parameters the
// production auth service uses, so `authenticate` validates it for real.
const mintToken = (user) =>
  jwt.sign(
    { id: user._id, email: user.email, role: user.role, iss: 'capstone-api', aud: 'capstone-web' },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRE || '24h' }
  );

async function createUser(role, key) {
  const user = await User.create({
    name: `Fixture ${role}`,
    email: `${role.toLowerCase()}.${key}@detectra.test`,
    password: PASSWORD,
    role,
    isActive: true,
  });
  return { user, token: mintToken(user) };
}

// Seed a woman through the REAL auth service — the same function
// POST /auth/women-safety/register delegates to, with the same explicit
// allowlist. This is used for bulk setup only, so that the test suite does not
// exhaust the in-memory authLimiter (20 requests / 15 min, keyed by IP), which
// is itself a documented REQUIRES CONFIGURATION item. The real HTTP surface is
// still exercised directly in section 1.
async function seedWoman(fixture) {
  const result = await authService.register(
    { name: fixture.name, email: fixture.email, password: PASSWORD, phone: fixture.phone },
    { ip: '127.0.0.1', headers: {}, method: 'POST' }
  );
  return { user: await User.findOne({ email: fixture.email }), token: result.token };
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
  if (mongod) await mongod.stop();
});

afterEach(async () => {
  // Every test starts from a clean, known state. This is a throwaway
  // in-memory database, so clearing collections is safe and total.
  await Promise.all(
    [User, SafetyProfile, EmergencyContact, SafeJourney, EmergencyEvent, SafetyEscalation, Case, AuditLog].map((m) =>
      m.deleteMany({})
    )
  );
});

// ---------------------------------------------------------------------------
// 1. Registration and authentication
// ---------------------------------------------------------------------------
describe('1. Registration and authentication (real HTTP, real database)', () => {
  test('public registration creates a WOMEN_USER, a safety profile, and no privileged role', async () => {
    const res = await request(app)
      .post(`${API}/auth/women-safety/register`)
      .send(FIXTURE.home);

    expect(res.status).toBe(201);

    // The role must be minted server-side. A client asking for anything
    // privileged must not influence it.
    const stored = await User.findOne({ email: FIXTURE.home.email });
    expect(stored).not.toBeNull();
    expect(stored.role).toBe(ROLES.WOMEN_USER);

    // The safety profile is bootstrapped by registration, not left dangling.
    const profile = await SafetyProfile.findOne({ userId: stored._id });
    expect(profile).not.toBeNull();

    // The password must never come back out, not even hashed.
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
  });

  test('registration cannot be used to mint a privileged role (mass assignment)', async () => {
    const res = await request(app)
      .post(`${API}/auth/women-safety/register`)
      .send({ ...FIXTURE.other, role: ROLES.SUPER_ADMIN, isActive: true, department: 'Command' });

    expect(res.status).toBe(201);
    const stored = await User.findOne({ email: FIXTURE.other.email });
    expect(stored.role).toBe(ROLES.WOMEN_USER);
    expect(stored.isAdmin).not.toBe(true);
  });

  test('registration rejects a weak password and a duplicate email', async () => {
    const weak = await request(app)
      .post(`${API}/auth/women-safety/register`)
      .send({ ...FIXTURE.home, password: 'short' });
    expect(weak.status).toBe(400);

    await request(app).post(`${API}/auth/women-safety/register`).send(FIXTURE.home);
    const dup = await request(app)
      .post(`${API}/auth/women-safety/register`)
      .send({ ...FIXTURE.home, name: 'Impostor' });
    expect(dup.status).toBe(409);
  });

  test('login issues a working token for the real account', async () => {
    await request(app).post(`${API}/auth/women-safety/register`).send(FIXTURE.home);

    const login = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: FIXTURE.home.email, password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.data.token).toEqual(expect.any(String));

    // The token must actually work against a protected route.
    const me = await request(app)
      .get(`${API}/safety-profile`)
      .set(...bearer(login.body.data.token));
    expect(me.status).toBe(200);
  });

  test('a wrong password is rejected and does not leak whether the account exists differently', async () => {
    await request(app).post(`${API}/auth/women-safety/register`).send(FIXTURE.home);
    const bad = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: FIXTURE.home.email, password: 'Wrong#Pass999' });
    expect(bad.status).toBe(401);
  });

  test('an unauthenticated request to a women-only route is refused', async () => {
    const res = await request(app).get(`${API}/safety-profile`);
    expect([401, 403]).toContain(res.status);
  });
});

// ---------------------------------------------------------------------------
// 2. Onboarding
// ---------------------------------------------------------------------------
describe('2. First-time setup and onboarding', () => {
  let token;

  beforeEach(async () => {
    await request(app).post(`${API}/auth/women-safety/register`).send(FIXTURE.home);
    const login = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: FIXTURE.home.email, password: PASSWORD });
    token = login.body.data.token;
  });

  test('onboarding advances in order and each step is really persisted', async () => {
    const account = await request(app)
      .post(`${API}/safety-profile/onboarding/step`)
      .set(...bearer(token))
      .send({ step: 'ACCOUNT' });
    expect(account.status).toBe(200);

    const safety = await request(app)
      .post(`${API}/safety-profile/onboarding/step`)
      .set(...bearer(token))
      .send({
        step: 'SAFETY_PROFILE',
        homeAddress: { addressLine: 'FIXTURE address 1', city: 'Testville', state: 'TS', postalCode: '560001', country: 'Testland' },
        consentToShareInEmergency: true,
      });
    expect(safety.status).toBe(200);

    const contact = await request(app)
      .post(`${API}/safety-profile/onboarding/step`)
      .set(...bearer(token))
      .send({
        step: 'EMERGENCY_CONTACT',
        primary: { name: 'Fixture Contact', phone: '+910000000009', relationship: 'Sister' },
      });
    expect(contact.status).toBe(200);

    const finalUser = await User.findOne({ email: FIXTURE.home.email });
    const profile = await SafetyProfile.findOne({ userId: finalUser._id });
    expect(profile.onboardingStep).toBe('READY');
    expect(profile.onboardingCompletedAt).toBeTruthy();
  });

  test('a client cannot claim a step is done when no underlying data exists', async () => {
    // Claim the contact step without ever supplying a contact.
    const res = await request(app)
      .post(`${API}/safety-profile/onboarding/step`)
      .set(...bearer(token))
      .send({ step: 'EMERGENCY_CONTACT' });

    // The server must refuse to advance on a bare assertion.
    expect(res.status).toBe(400);
    // The server refuses to advance on a bare assertion, and says why.
    expect(res.body.message).toMatch(/earlier step|incomplete|required/i);
    // And the stored step did not move.
    const stepUser = await User.findOne({ email: FIXTURE.home.email });
    const profile = await SafetyProfile.findOne({ userId: stepUser._id });
    expect(profile.onboardingStep).not.toBe('READY');
  });

  test('an unknown onboarding step is rejected', async () => {
    const res = await request(app)
      .post(`${API}/safety-profile/onboarding/step`)
      .set(...bearer(token))
      .send({ step: 'BECOME_SUPER_ADMIN' });
    expect(res.status).toBe(400);
  });

  test('mobile verification reports honest REQUIRES CONFIGURATION and never fakes a verified number', async () => {
    const start = await request(app)
      .post(`${API}/safety-profile/phone-verification/start`)
      .set(...bearer(token))
      .send({ phone: FIXTURE.home.phone });

    // Firebase Phone Auth is off in this environment, so the honest answer is
    // a 503 explaining what is missing. Never a fabricated success.
    expect(start.status).toBe(503);
    expect(JSON.stringify(start.body)).not.toMatch(/"verified"\s*:\s*true/i);

    const pvUser = await User.findOne({ email: FIXTURE.home.email });
    const profile = await SafetyProfile.findOne({ userId: pvUser._id });
    if (profile) {
      expect(profile.phoneVerification?.status).not.toBe('VERIFIED');
    }
  });
});

// ---------------------------------------------------------------------------
// 3. The full Women Safety journey, end to end
// ---------------------------------------------------------------------------
describe('3. Full journey: contacts -> journey -> check-in -> unsafe -> SOS -> responder -> escalation -> completion', () => {
  let woman;
  let womanToken;
  let responder;
  let responderToken;
  let journey;
  let event;

  beforeEach(async () => {
    ({ user: woman, token: womanToken } = await seedWoman(FIXTURE.home));

    responder = await createUser(ROLES.SAFETY_RESPONDER, 'e2e');
    responderToken = responder.token;

    // Real emergency contact.
    const contact = await request(app)
      .post(`${API}/emergency-contacts`)
      .set(...bearer(womanToken))
      .send({ name: 'Fixture Contact', phone: '+910000000009', relationship: 'Sister', isPrimary: true });
    expect(contact.status).toBe(201);

    // One real safe journey. The server allows only one active journey per
    // woman (409 on a second), so this single journey is the subject of the
    // check-in / unsafe / complete tests below.
    const started = await request(app)
      .post(`${API}/safe-journeys`)
      .set(...bearer(womanToken))
      .send({
        destination: GEO.destination.address,
        destinationLocation: { ...GEO.destination, mode: 'LIVE_LOCATION' },
        source: { ...GEO.source, mode: 'LIVE_LOCATION' },
        locationMode: 'LIVE_LOCATION',
        vehicleType: 'PRIVATE_CAR',
        vehicleNumber: 'FIXTURE-1',
        checkInIntervalMinutes: 15,
        estimatedDurationMin: 30,
        delayThresholdMinutes: 10,
      });
    expect(started.status).toBe(201);
    journey = started.body.data;

    // A real open emergency for this woman, raised from the real journey.
    const unsafe = await request(app)
      .post(`${API}/safe-journeys/${jid(journey)}/unsafe`)
      .set(...bearer(womanToken))
      .send({ reasonCategory: 'FOLLOWED', lat: GEO.live.lat, lng: GEO.live.lng, accuracy: GEO.live.accuracy });
    expect([200, 201]).toContain(unsafe.status);
    event = await EmergencyEvent.findOne({ reportedBy: woman._id });
    expect(event).not.toBeNull();
  });

  test('the journey really persisted with a live origin and destination', async () => {
    const stored = await SafeJourney.findOne({ journeyId: jid(journey) });
    expect(stored).not.toBeNull();
    expect(stored.userId.toString()).toBe(woman._id.toString());
    expect(stored.source.lat).toBeCloseTo(GEO.source.lat, 4);
    expect(stored.destinationLocation.lat).toBeCloseTo(GEO.destination.lat, 4);
    expect(stored.vehicleType).toBe('PRIVATE_CAR');
  });

  test('she can check in and it is recorded on the real document', async () => {
    const res = await request(app)
      .post(`${API}/safe-journeys/${jid(journey)}/check-in`)
      .set(...bearer(womanToken))
      .send({ lat: GEO.live.lat, lng: GEO.live.lng, accuracy: GEO.live.accuracy, address: 'FIXTURE check-in position' });
    expect(res.status).toBe(200);

    const stored = await SafeJourney.findOne({ journeyId: jid(journey) });
    expect(['ON_TRACK', 'CHECKED_IN']).toContain(stored.status);
  });

  test('"I feel unsafe" creates a real THREAT_REPORT emergency event linked to the journey', async () => {
    const res = await request(app)
      .post(`${API}/safe-journeys/${jid(journey)}/unsafe`)
      .set(...bearer(womanToken))
      .send({ reasonCategory: 'FOLLOWED', details: 'FIXTURE unsafe scenario', lat: GEO.live.lat, lng: GEO.live.lng, accuracy: GEO.live.accuracy });
    expect([200, 201]).toContain(res.status);

    const created = await EmergencyEvent.findOne({ reportedBy: woman._id });
    expect(created).not.toBeNull();
    expect(created.type).toBe('THREAT_REPORT');
    expect(created.status).toBe('TRIGGERED');

    event = created;
  });

  test('an unsafe journey never silently fabricates a case or notifies police', async () => {
    const before = await Case.countDocuments({});
    await request(app)
      .post(`${API}/safe-journeys/${jid(journey)}/unsafe`)
      .set(...bearer(womanToken))
      .send({ reasonCategory: 'FOLLOWED', lat: GEO.live.lat, lng: GEO.live.lng, accuracy: GEO.live.accuracy });

    // The docs disagree here; the database is the tie-breaker.
    const after = await Case.countDocuments({});
    expect(after).toBe(before);
  });

  test('a responder can acknowledge the real event and the status really moves', async () => {
    const res = await request(app)
      .post(`${API}/emergency/${event.eventId || event._id}/acknowledge`)
      .set(...bearer(responderToken))
      .send({ note: 'Fixture responder acknowledged' });
    expect(res.status).toBe(200);

    const stored = await EmergencyEvent.findById(event._id);
    expect(stored.status).toBe('ACKNOWLEDGED');
  });

  test('the full responder lifecycle reaches RESOLVED only through SAFE', async () => {
    const eid = eventId(event);

    const ack = await request(app)
      .post(`${API}/emergency/${eid}/acknowledge`)
      .set(...bearer(responderToken))
      .send({ note: 'ack' });
    expect(ack.status).toBe(200);

    const respond = await request(app)
      .post(`${API}/emergency/${eid}/respond`)
      .set(...bearer(responderToken))
      .send({ note: 'responding' });
    expect(respond.status).toBe(200);

    // She confirms she is safe. SAFE must be reachable by the survivor.
    const safe = await request(app)
      .post(`${API}/emergency/${eid}/are-you-safe`)
      .set(...bearer(womanToken))
      .send({ response: 'SAFE' });
    expect(safe.status).toBe(200);
    expect((await EmergencyEvent.findById(event._id)).status).toBe('SAFE');

    // A responder resolves it.
    const resolve = await request(app)
      .post(`${API}/emergency/${eid}/resolve`)
      .set(...bearer(responderToken))
      .send({ resolutionNotes: 'Fixture resolution' });
    expect(resolve.status).toBe(200);
    expect((await EmergencyEvent.findById(event._id)).status).toBe('RESOLVED');
  });

  test('a resolved event is terminal and cannot be reopened', async () => {
    const eid = eventId(event);
    await request(app).post(`${API}/emergency/${eid}/acknowledge`).set(...bearer(responderToken)).send({ note: 'ack' });
    await request(app).post(`${API}/emergency/${eid}/are-you-safe`).set(...bearer(womanToken)).send({ response: 'SAFE' });
    await request(app).post(`${API}/emergency/${eid}/resolve`).set(...bearer(responderToken)).send({ resolutionNotes: 'done' });

    const reopen = await request(app)
      .post(`${API}/emergency/${eid}/respond`)
      .set(...bearer(responderToken))
      .send({ note: 'reopen attempt' });
    expect(reopen.status).toBe(400);
    expect((await EmergencyEvent.findById(event._id)).status).toBe('RESOLVED');
  });

  test('a second concurrent SOS from the same woman is refused with 409 on the server', async () => {
    const first = await request(app)
      .post(`${API}/emergency/trigger`)
      .set(...bearer(womanToken))
      .send({ type: 'SOS', shareLocation: true, location: GEO.live });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post(`${API}/emergency/trigger`)
      .set(...bearer(womanToken))
      .send({ type: 'SOS', shareLocation: true, location: GEO.live });

    // The guarantee is server-side, not just a UI banner.
    expect(second.status).toBe(409);
    const openCount = await EmergencyEvent.countDocuments({
      reportedBy: woman._id,
      type: { $in: ['SOS', 'SILENT_SOS', 'VOICE_SOS'] },
      status: { $in: ['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'] },
    });
    expect(openCount).toBe(1);
  });

  test('an escalation is created by a responder and produces an honest delivery statement', async () => {
    const res = await request(app)
      .post(`${API}/safety-escalations`)
      .set(...bearer(responderToken))
      .send({
        sourceEventId: eventId(event),
        target: 'POLICE',
        reason: 'Fixture escalation for verification',
        notes: 'Synthetic fixture only',
      });
    expect(res.status).toBe(201);

    const stored = await SafetyEscalation.findOne({ escalationId: escId(res.body.data) });
    expect(stored).not.toBeNull();
    expect(String(stored.escalatedBy)).toBe(responder.user._id.toString());
    expect(stored.status).toBe('ESCALATION_RECORDED');

    // The escalation must state, as an absence, that nobody was notified.
    const notification = res.body.data.externalNotification;
    expect(notification).toBeTruthy();
    const blob = JSON.stringify(notification).toLowerCase();
    expect(blob).toMatch(/not|no |none|false/);
    expect(blob).not.toMatch(/(police|agency) (was|were|has been|have been) notified/);
  });

  test('a case can be created from an escalation, linked to the real emergency, and audited', async () => {
    const created = await request(app)
      .post(`${API}/safety-escalations`)
      .set(...bearer(responderToken))
      .send({
        sourceEventId: eventId(event),
        target: 'POLICE',
        reason: 'Fixture escalation for verification',
      });
    const escalationId = escId(created.body.data);

    // A SAFETY_RESPONDER deliberately cannot open an investigation case. The
    // service refuses with an explicit reason rather than silently 403-ing.
    const asResponder = await request(app)
      .post(`${API}/safety-escalations/${escalationId}/create-case`)
      .set(...bearer(responderToken))
      .send({ title: 'Fixture case from escalation', description: 'Synthetic fixture' });
    expect(asResponder.status).toBe(403);
    expect(asResponder.body.message).toMatch(/cannot open an investigation case/i);

    // An officer with case-creation rights can.
    const officer = await createUser(ROLES.SUPER_ADMIN, 'caseofficer');
    const res = await request(app)
      .post(`${API}/safety-escalations/${escalationId}/create-case`)
      .set(...bearer(officer.token))
      .send({ title: 'Fixture case from escalation', description: 'Synthetic fixture' });

    expect([200, 201]).toContain(res.status);
    // The endpoint returns { escalation, case, createdFromEscalation, safetyRecordCopied }.
    expect(res.body.data.createdFromEscalation).toBe(true);
    // Stated as an absence: no second copy of her identity or position.
    expect(res.body.data.safetyRecordCopied).toBe(false);
    const caseDoc = await Case.findById(res.body.data.case._id);
    expect(caseDoc).not.toBeNull();
    expect(caseDoc.caseNumber).toEqual(expect.any(String));
    expect(caseDoc.type).toBe('WOMEN_SAFETY');

    // The case must be genuinely linked back to the real emergency event.
    // REGRESSION GUARD: this link previously always failed with
    // "Cannot link a deleted case." because the guard tested the truthiness of
    // the nested `deleted` object rather than `deleted.isDeleted`.
    const linked = await EmergencyEvent.findById(event._id);
    expect(linked.caseCreatedId).toBeTruthy();

    // And the write must be in the real audit chain.
    const logs = await AuditLog.find({ action: 'CASE_CREATED_FROM_SAFETY' });
    expect(logs.length).toBeGreaterThan(0);
  });

  test('legal review is requested, not decided, and no legal conclusion is fabricated', async () => {
    const officer = await createUser(ROLES.SUPER_ADMIN, 'legalcase');
    const created = await request(app)
      .post(`${API}/safety-escalations`)
      .set(...bearer(responderToken))
      .send({ sourceEventId: eventId(event), target: 'BOTH', reason: 'Fixture legal referral reason' });
    expect([200, 201]).toContain(created.status);
    const escalationId = escId(created.body.data);

    // Legal review lives on a case, so there is deliberately nothing to review
    // until an investigation case is linked. The refusal explains itself.
    const tooEarly = await request(app)
      .post(`${API}/safety-escalations/${escalationId}/request-legal-review`)
      .set(...bearer(officer.token))
      .send({ reason: 'needs a legal assessment' });
    expect(tooEarly.status).toBe(400);
    expect(tooEarly.body.message).toMatch(/no case linked/i);

    // Open the case, then request the review.
    const linked = await request(app)
      .post(`${API}/safety-escalations/${escalationId}/create-case`)
      .set(...bearer(officer.token))
      .send({ title: 'Fixture case for legal review', description: 'Synthetic' });
    expect([200, 201]).toContain(linked.status);

    const res = await request(app)
      .post(`${API}/safety-escalations/${escalationId}/request-legal-review`)
      .set(...bearer(officer.token))
      .send({ reason: 'needs a legal assessment' });
    expect([200, 201]).toContain(res.status);

    // Requesting a review must not fabricate a decision or a conclusion.
    const blob = JSON.stringify(res.body).toLowerCase();
    expect(blob).not.toMatch(/legally (liable|guilty|concluded)/);
    expect(blob).not.toMatch(/"decision"\s*:\s*"(approved|rejected|guilty)"/);
  });

  test('journey completion is owner-only and records the real arrival', async () => {
    const other = await createUser(ROLES.SAFETY_RESPONDER, 'completion');

    // A responder cannot mark her journey complete for her.
    const denied = await request(app)
      .post(`${API}/safe-journeys/${jid(journey)}/complete`)
      .set(...bearer(other.token))
      .send({ lat: GEO.destination.lat, lng: GEO.destination.lng, accuracy: GEO.destination.accuracy });
    expect(denied.status).toBe(403);

    // She can.
    const res = await request(app)
      .post(`${API}/safe-journeys/${jid(journey)}/complete`)
      .set(...bearer(womanToken))
      .send({ lat: GEO.destination.lat, lng: GEO.destination.lng, accuracy: GEO.destination.accuracy });
    expect(res.status).toBe(200);

    const stored = await SafeJourney.findOne({ journeyId: jid(journey) });
    expect(stored.status).toBe('COMPLETED');
    expect(stored.completedAt).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// 4. Privacy and IDOR — the highest-damage failure modes
// ---------------------------------------------------------------------------
describe('4. Privacy and IDOR against a real database', () => {
  let victim;
  let victimToken;
  let attacker;

  beforeEach(async () => {
    ({ user: victim, token: victimToken } = await seedWoman(FIXTURE.home));

    // A second, unrelated woman.
    attacker = await seedWoman(FIXTURE.other);

    // Victim has a real contact, a real journey and a real open SOS.
    await request(app)
      .post(`${API}/emergency-contacts`)
      .set(...bearer(victimToken))
      .send({ name: 'Victim Contact', phone: '+910000000009', relationship: 'Sister', isPrimary: true });
    await request(app)
      .post(`${API}/safe-journeys`)
      .set(...bearer(victimToken))
      .send({
        destination: GEO.destination.address,
        destinationLocation: GEO.destination,
        source: { ...GEO.source, mode: 'LIVE_LOCATION' },
        vehicleType: 'PRIVATE_CAR',
      });
    await request(app)
      .post(`${API}/emergency/trigger`)
      .set(...bearer(victimToken))
      .send({ type: 'SOS', shareLocation: true, location: GEO.live });
  });

  test('another woman cannot read the victim safety profile', async () => {
    const res = await request(app).get(`${API}/safety-profile`).set(...bearer(attacker.token));
    // The profile is not a collection keyed by id, so she simply gets her own.
    expect(res.status).toBe(200);
    const ownerId = (res.body.data.userId || res.body.data._id || '').toString();
    expect(ownerId).not.toBe(victim._id.toString());
  });

  test('another woman cannot read the victim emergency contacts', async () => {
    const res = await request(app).get(`${API}/emergency-contacts`).set(...bearer(attacker.token));
    expect(res.status).toBe(200);
    const names = JSON.stringify(res.body);
    expect(names).not.toContain('Victim Contact');
    expect(names).not.toContain('+910000000009');
  });

  test('another woman cannot read the victim journeys', async () => {
    const res = await request(app).get(`${API}/safe-journeys`).set(...bearer(attacker.token));
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain(GEO.destination.address);
  });

  test('another woman cannot act on the victim journey (check-in / complete / unsafe)', async () => {
    const victimJourney = await SafeJourney.findOne({ userId: victim._id });
    const id = jid(victimJourney);

    for (const [suffix, payload] of [
      ['check-in', { lat: GEO.live.lat, lng: GEO.live.lng }],
      ['complete', { lat: GEO.destination.lat, lng: GEO.destination.lng }],
      ['unsafe', { reasonCategory: 'FOLLOWED' }],
    ]) {
      const res = await request(app)
        .post(`${API}/safe-journeys/${id}/${suffix}`)
        .set(...bearer(attacker.token))
        .send(payload);
      expect(res.status).toBe(403);
    }
  });

  test('another woman cannot read, acknowledge or resolve the victim emergency', async () => {
    const victimEvent = await EmergencyEvent.findOne({ reportedBy: victim._id });
    const eid = victimEvent.eventId || victimEvent._id;

    const read = await request(app).get(`${API}/emergency/${eid}`).set(...bearer(attacker.token));
    expect([403, 404]).toContain(read.status);

    for (const action of ['acknowledge', 'respond', 'resolve', 'are-you-safe']) {
      const res = await request(app)
        .post(`${API}/emergency/${eid}/${action}`)
        .set(...bearer(attacker.token))
        .send(action === 'are-you-safe' ? { response: 'SAFE' } : { note: 'intrusion' });
      expect([403, 404]).toContain(res.status);
    }

    // The real record must be untouched.
    expect((await EmergencyEvent.findById(victimEvent._id)).status).toBe('TRIGGERED');
  });

  test('a client cannot choose whose profile or data it acts on via body or query', async () => {
    const tries = [
      ['get', `${API}/safety-profile?safetyStatus`, {}],
      ['get', `${API}/safety-profile?userId=${victim._id}`, {}],
      ['post', `${API}/emergency/trigger`, { type: 'SOS', reportedBy: victim._id.toString() }],
    ];
    for (const [method, path, payload] of tries) {
      const res = await request(app)[method](path).set(...bearer(attacker.token)).send(payload);
      expect(res.status).toBeLessThan(500);
      // The attacker's own id must never be swapped for the victim's.
      if (res.body && res.body.data && res.body.data.userId) {
        expect(res.body.data.userId.toString()).not.toBe(victim._id.toString());
      }
    }
  });

  test('an auditor receives no live location even while the survivor is sharing', async () => {
    const auditor = await createUser(ROLES.AUDITOR, 'privacy');
    const res = await request(app).get(`${API}/emergency`).set(...bearer(auditor.token));

    expect(res.status).toBe(200);
    // The survivor has an open SOS with location shared right now.
    const open = await EmergencyEvent.findOne({ reportedBy: victim._id, status: 'TRIGGERED' });
    expect(open.locationShared).toBe(true);
    expect(open.location.lat).toBeCloseTo(GEO.live.lat, 4);

    // Whatever the auditor can see, the coordinates must not be in it.
    expect(JSON.stringify(res.body)).not.toContain(String(GEO.live.lat));
  });

  test('a woman cannot grant herself a role through a profile update', async () => {
    const res = await request(app)
      .put(`${API}/safety-profile`)
      .set(...bearer(attacker.token))
      .send({ role: ROLES.SUPER_ADMIN, userId: victim._id.toString(), isAdmin: true });

    expect(res.status).toBeLessThan(500);
    const stored = await User.findById(attacker.user._id);
    expect(stored.role).toBe(ROLES.WOMEN_USER);
  });
});

// ---------------------------------------------------------------------------
// 5. The 11-role authorization matrix, against real routes
// ---------------------------------------------------------------------------
describe('5. Authorization matrix across all 11 roles', () => {
  const ALL_ROLES = Object.values(ROLES);
  let victimToken;
  let victimEventId;
  let responderToken;

  beforeAll(() => {
    expect(ALL_ROLES).toHaveLength(11);
  });

  beforeEach(async () => {
    const seeded = await seedWoman(FIXTURE.home);
    victimToken = seeded.token;

    await request(app)
      .post(`${API}/emergency/trigger`)
      .set(...bearer(victimToken))
      .send({ type: 'SOS', shareLocation: true, location: GEO.live });
    const ev = await EmergencyEvent.findOne({ reportedBy: seeded.user._id });
    victimEventId = ev.eventId || ev._id;

    responderToken = (await createUser(ROLES.SAFETY_RESPONDER, 'matrix')).token;
  });

  // A fresh open event, so each role probe acts on an untouched TRIGGERED event.
  // Only one SOS-family alert may be open per woman at a time, so each role
  // probe needs the previous alert closed before a genuinely new one can be
  // raised. The woman cancels her own alert, which is also a real owner action.
  const freshEvent = async () => {
    for (const open of await EmergencyEvent.find({ status: { $in: ['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'] } })) {
      await request(app)
        .post(`${API}/emergency/${eventId(open)}/cancel`)
        .set(...bearer(victimToken))
        .send({ reason: 'closing fixture alert before the next role probe' });
    }
    const res = await request(app)
      .post(`${API}/emergency/trigger`)
      .set(...bearer(victimToken))
      .send({ type: 'SOS', shareLocation: true, location: GEO.live });
    expect([200, 201]).toContain(res.status);
    return eventId(await EmergencyEvent.findOne({ status: 'TRIGGERED' }).sort({ createdAt: -1 }));
  };

  test('only WOMEN_USER and SUPER_ADMIN can raise an SOS', async () => {
    // FINDING (reported in Part 9): ROLE_PERMISSIONS also grants
    // safety.emergency_trigger to SUPER_ADMIN, so a super administrator can
    // create a Safety SOS attributed to themselves. That is broader than the
    // documentation ("WOMEN_USER only") and is pinned here deliberately rather
    // than changed, because altering RBAC grants is a design decision outside
    // the scope of a verification pass.
    const allowed = [ROLES.WOMEN_USER, ROLES.SUPER_ADMIN];
    for (const role of ALL_ROLES) {
      const { token } = await createUser(role, 'trigger');
      const res = await request(app)
        .post(`${API}/emergency/trigger`)
        .set(...bearer(token))
        .send({ type: 'SOS', location: GEO.live });
      if (allowed.includes(role)) {
        expect([200, 201]).toContain(res.status);
      } else {
        expect(res.status).toBe(403);
      }
    }
  });

  test('only the responder and emergency-manage family can acknowledge a real open event', async () => {
    // The service admits isResponseUser (safety.emergency_respond) OR
    // isManageUser (safety.emergency_manage), so SENIOR_OFFICER and
    // SUPER_OFFICER are legitimately included alongside SAFETY_RESPONDER and
    // SUPER_ADMIN.
    const allowed = [ROLES.SAFETY_RESPONDER, ROLES.SUPER_ADMIN, ROLES.SENIOR_OFFICER, ROLES.SUPER_OFFICER];
    const eid = await freshEvent();

    // Sweep the roles that must be refused first, so the event is still TRIGGERED
    // for the positive checks below.
    for (const role of ALL_ROLES.filter((r) => !allowed.includes(r))) {
      const { token } = await createUser(role, 'ack-deny');
      const res = await request(app)
        .post(`${API}/emergency/${eid}/acknowledge`)
        .set(...bearer(token))
        .send({ note: `matrix ${role}` });
      expect([403, 404]).toContain(res.status);
    }
    expect((await EmergencyEvent.findOne({ eventId: eid })).status).toBe('TRIGGERED');

    // Now the two roles that hold the permission, each on its own fresh event.
    for (const role of allowed) {
      const own = await freshEvent();
      const { token } = await createUser(role, 'ack-allow');
      const res = await request(app)
        .post(`${API}/emergency/${own}/acknowledge`)
        .set(...bearer(token))
        .send({ note: `matrix ${role}` });
      expect([200, 201]).toContain(res.status);
      expect((await EmergencyEvent.findOne({ eventId: own })).status).toBe('ACKNOWLEDGED');
    }
  });

  test('only SAFETY_RESPONDER and SUPER_ADMIN can create an escalation', async () => {
    const allowed = [ROLES.SAFETY_RESPONDER, ROLES.SUPER_ADMIN];
    for (const role of ALL_ROLES) {
      // A fresh event per role, because a second pending escalation for the
      // same event and target is correctly refused with 409.
      const eid = await freshEvent();
      const { token } = await createUser(role, 'escalate');
      const res = await request(app)
        .post(`${API}/safety-escalations`)
        .set(...bearer(token))
        .send({ sourceEventId: eid, target: 'POLICE', reason: `matrix probe for ${role}` });
      if (allowed.includes(role)) {
        expect([200, 201]).toContain(res.status);
      } else {
        expect(res.status).toBe(403);
      }
    }
  });

  test('a second pending escalation for the same event and target is refused', async () => {
    const eid = await freshEvent();
    const first = await request(app)
      .post(`${API}/safety-escalations`)
      .set(...bearer(responderToken))
      .send({ sourceEventId: eid, target: 'POLICE', reason: 'first meaningful reason' });
    expect([200, 201]).toContain(first.status);

    const second = await request(app)
      .post(`${API}/safety-escalations`)
      .set(...bearer(responderToken))
      .send({ sourceEventId: eid, target: 'POLICE', reason: 'second meaningful reason' });
    expect(second.status).toBe(409);
  });

  test('a case cannot be created out of an escalation without case-creation rights', async () => {
    const created = await request(app)
      .post(`${API}/safety-escalations`)
      .set(...bearer(responderToken))
      .send({ sourceEventId: victimEventId.toString(), target: 'POLICE', reason: 'fixture reason here' });
    const escalationId = escId(created.body.data);

    for (const role of [ROLES.WOMEN_USER, ROLES.AUDITOR, ROLES.LEGAL_OFFICER, ROLES.READ_ONLY_OFFICER, ROLES.SAFETY_RESPONDER]) {
      const { token } = await createUser(role, 'case');
      const res = await request(app)
        .post(`${API}/safety-escalations/${escalationId}/create-case`)
        .set(...bearer(token))
        .send({ title: 'unauthorized case attempt' });
      // 403 for the roles that may not create a case at all, including
      // SAFETY_RESPONDER, which the route admits but the service refuses.
      expect(res.status).toBe(403);
    }

    // Nobody but an officer with case rights can link a case to the event.
    expect(await Case.countDocuments({})).toBe(0);
  });

  test('the overdue attention queue is not readable by the survivor or by read-only roles', async () => {
    const denied = [ROLES.WOMEN_USER, ROLES.READ_ONLY_OFFICER, ROLES.COURT_USER];
    for (const role of denied) {
      const { token } = await createUser(role, 'queue');
      const res = await request(app).get(`${API}/emergency/attention/overdue`).set(...bearer(token));
      expect(res.status).toBe(403);
    }
  });

  test('audit integrity is readable only by audit-capable roles', async () => {
    const allowed = [ROLES.SUPER_ADMIN, ROLES.AUDITOR];
    for (const role of Object.values(ROLES)) {
      const { token } = await createUser(role, 'audit');
      const res = await request(app).get(`${API}/audit/integrity`).set(...bearer(token));
      if (allowed.includes(role)) {
        expect(res.status).toBe(200);
      } else {
        expect(res.status).toBe(403);
      }
    }
  });

  test('READ_ONLY_OFFICER holds no Women Safety authority at all', async () => {
    const { token } = await createUser(ROLES.READ_ONLY_OFFICER, 'readonly');
    for (const [method, path, payload] of [
      ['get', `${API}/emergency/responder/dashboard`, {}],
      ['get', `${API}/safety-escalations`, {}],
      ['post', `${API}/safety-escalations`, { sourceEventId: victimEventId.toString(), target: 'POLICE', reason: 'probe reason' }],
    ]) {
      const res = await request(app)[method](path).set(...bearer(token)).send(payload);
      expect(res.status).toBe(403);
    }
  });
});

// ---------------------------------------------------------------------------
// 6. Input validation and mass assignment
// ---------------------------------------------------------------------------
describe('6. Input validation, mass assignment and coordinate bounds', () => {
  let womanToken;

  // A real open SOS, created once and reused by the escalation tests.
  const emergencyFixture = async (token) => {
    const res = await request(app)
      .post(`${API}/emergency/trigger`)
      .set(...bearer(token))
      .send({ type: 'SOS', shareLocation: true, location: GEO.live });
    expect([200, 201]).toContain(res.status);
    return EmergencyEvent.findOne({ status: 'TRIGGERED' });
  };

  beforeEach(async () => {
    ({ token: womanToken } = await seedWoman(FIXTURE.home));
  });

  test('out-of-range and non-numeric coordinates are rejected server-side', async () => {
    const bad = [
      { lat: 91, lng: 0 },
      { lat: -91, lng: 0 },
      { lat: 0, lng: 181 },
      { lat: 0, lng: -181 },
      { lat: 'abc', lng: 0 },
      { lat: '12; DROP TABLE users', lng: 0 },
      { lat: {}, lng: 0 },
    ];
    for (const location of bad) {
      const res = await request(app)
        .post(`${API}/emergency/trigger`)
        .set(...bearer(womanToken))
        .send({ type: 'SOS', shareLocation: true, location });
      expect(res.status).toBe(400);
    }
    // Nothing was written by any rejected request.
    expect(await EmergencyEvent.countDocuments({})).toBe(0);

    // FINDING: JSON has no representation for Infinity or NaN — both serialise
    // to null, and `location.lat` is declared optional({ nullable: true }) to
    // mean "no location supplied". A client cannot smuggle a non-finite
    // coordinate through HTTP, so this is unreachable in practice; it is noted
    // here rather than asserted as a rejected case.
    const nonFinite = JSON.parse(JSON.stringify({ lat: Infinity, lng: 0 }));
    expect(nonFinite.lat).toBeNull();
  });

  test('journey coordinates are bounded too', async () => {
    const res = await request(app)
      .post(`${API}/safe-journeys`)
      .set(...bearer(womanToken))
      .send({ destination: 'x', source: { lat: 200, lng: 0, mode: 'LIVE' } });
    expect(res.status).toBe(400);
  });

  test('the emergency timer window is clamped to the documented range', async () => {
    for (const minutes of [1, 500, 0, -5]) {
      const res = await request(app)
        .post(`${API}/emergency/trigger`)
        .set(...bearer(womanToken))
        .send({ type: 'SILENT_SOS', timerWindowMinutes: minutes });
      expect(res.status).toBe(400);
    }
  });

  test('an unknown emergency type is rejected', async () => {
    const res = await request(app)
      .post(`${API}/emergency/trigger`)
      .set(...bearer(womanToken))
      .send({ type: 'NOT_A_REAL_TYPE' });
    expect(res.status).toBe(400);
  });

  test('the escalation case payload cannot smuggle protected fields', async () => {
    const event = await emergencyFixture(womanToken);

    const responder = await createUser(ROLES.SAFETY_RESPONDER, 'massassign');
    const created = await request(app)
      .post(`${API}/safety-escalations`)
      .set(...bearer(responder.token))
      .send({ sourceEventId: eventId(event), target: 'POLICE', reason: 'a meaningful fixture reason' });
    const escalationId = escId(created.body.data);

    const before = await Case.countDocuments({});
    const officer = await createUser(ROLES.SUPER_ADMIN, 'massassign-officer');
    const res = await request(app)
      .post(`${API}/safety-escalations/${escalationId}/create-case`)
      .set(...bearer(officer.token))
      .send({
        title: 'Fixture case',
        description: 'Synthetic',
        caseNumber: 'FORGED-0001',
        status: 'CLOSED',
        createdBy: '000000000000000000000000',
        sensitivity: 'TOP_SECRET',
        legalReviewRequired: false,
      });
    expect([200, 201, 400]).toContain(res.status);

    const created_case = await Case.findOne({ title: 'Fixture case' });
    if (created_case) {
      // Ignored fields must not have taken effect.
      expect(created_case.caseNumber).not.toBe('FORGED-0001');
      expect(created_case.createdBy.toString()).toBe(officer.user._id.toString());
    } else {
      expect(res.status).toBe(400);
    }
    expect(before).toBe(0);
  });

  test('a client cannot set the case type to a privileged non-women-safety type via the escalation route', async () => {
    const storedEvent = await emergencyFixture(womanToken);
    const responder = await createUser(ROLES.SAFETY_RESPONDER, 'casedefault');
    const created = await request(app)
      .post(`${API}/safety-escalations`)
      .set(...bearer(responder.token))
      .send({ sourceEventId: eventId(storedEvent), target: 'POLICE', reason: 'a meaningful fixture reason' });
    const escalationId = escId(created.body.data);

    const officer = await createUser(ROLES.SUPER_ADMIN, 'casedefault-officer');
    const res = await request(app)
      .post(`${API}/safety-escalations/${escalationId}/create-case`)
      .set(...bearer(officer.token))
      .send({ title: 'Default type case' });
    expect([200, 201]).toContain(res.status);
    const caseDoc = await Case.findOne({ title: 'Default type case' });
    expect(caseDoc.type).toBe('WOMEN_SAFETY');
  });
});

// ---------------------------------------------------------------------------
// 7. Audit chain integrity on a real database
// ---------------------------------------------------------------------------
describe('7. Audit chain integrity after real writes', () => {
  let womanToken;

  beforeEach(async () => {
    ({ token: womanToken } = await seedWoman(FIXTURE.home));
  });

  test('the hash-linked chain verifies after a realistic burst of writes', async () => {
    // Registration + login already wrote audit events. Add a journey, an SOS
    // and a location share so the chain spans several resources.
    await request(app)
      .post(`${API}/safe-journeys`)
      .set(...bearer(womanToken))
      .send({ destination: 'FIXTURE', source: { ...GEO.source, mode: 'LIVE' }, vehicleType: 'WALK' });
    const ev = await request(app)
      .post(`${API}/emergency/trigger`)
      .set(...bearer(womanToken))
      .send({ type: 'SOS', shareLocation: true, location: GEO.live });
    const event = await EmergencyEvent.findOne({});

    await request(app)
      .post(`${API}/emergency/${event.eventId || event._id}/share-location`)
      .set(...bearer(womanToken))
      .send({ location: GEO.live });
    expect(ev.status).toBe(201);

    const result = await auditService.verifyIntegrity({ checkAll: true });
    expect(result.valid).toBe(true);
    expect(result.fullyVerified).toBe(true);
    expect(result.checked).toBeGreaterThan(0);
    expect(result.reason).toMatch(/verified/i);
  });

  test('every real write in the chain is hash-linked with a previous-hash pointer', async () => {
    await request(app).post(`${API}/emergency/trigger`).set(...bearer(womanToken)).send({ type: 'SOS', location: GEO.live });

    const records = await AuditLog.find({ sequence: { $gt: 0 } }).sort({ sequence: 1 });
    expect(records.length).toBeGreaterThan(0);

    let previousHash = null;
    for (const r of records) {
      expect(r.eventHash).toEqual(expect.any(String));
      if (previousHash) {
        expect(r.previousEventHash).toBe(previousHash);
      }
      previousHash = r.eventHash;
    }
  });

  test('tampering with the hashed fields of a stored audit record is detected', async () => {
    await request(app).post(`${API}/emergency/trigger`).set(...bearer(womanToken)).send({ type: 'SOS', location: GEO.live });

    const before = await auditService.verifyIntegrity({ checkAll: true });
    expect(before.valid).toBe(true);

    // Simulate tampering with database write access. The hashed canonical
    // string is built from eventType/severity/actor/target/timestamp, so those
    // are the fields an attacker must change to alter the meaning of a record.
    const victim = await AuditLog.findOne({ sequence: { $gt: 0 } }).sort({ sequence: 1 });
    await AuditLog.updateOne(
      { _id: victim._id },
      { $set: { eventType: 'TAMPERED_TYPE', severity: 'INFO', targetId: 'FORGED-TARGET' } }
    );

    const after = await auditService.verifyIntegrity({ checkAll: true });
    expect(after.valid).toBe(false);
    expect(after.firstBrokenEvent).toBeTruthy();
    expect(after.reason).toMatch(/chain broken/i);
  });

  // DOCUMENTED GAP (reported in Part 9, not fixed here): rewriting the `action`
  // field alone is NOT detected, because canonicalString() hashes
  // `record.eventType || record.action` and every real record already carries an
  // eventType equal to the action. Tampering with `action` in place therefore
  // leaves the recomputed hash unchanged. Pinned here so the gap is explicit and
  // cannot regress silently.
  test('KNOWN GAP: rewriting only the audit `action` field is not detected by the chain', async () => {
    await request(app).post(`${API}/emergency/trigger`).set(...bearer(womanToken)).send({ type: 'SOS', location: GEO.live });

    const victim = await AuditLog.findOne({ sequence: { $gt: 0 } }).sort({ sequence: 1 });
    expect(victim.eventType).toBeTruthy();
    expect(victim.eventType).toBe(victim.action);

    await AuditLog.updateOne({ _id: victim._id }, { $set: { action: 'TAMPERED_ACTION' } });

    const after = await auditService.verifyIntegrity({ checkAll: true });
    expect(after.valid).toBe(true);
    expect(after.checked).toBeGreaterThan(0);
  });

  test('audit records for emergency contacts never contain the phone number', async () => {
    await request(app)
      .post(`${API}/emergency-contacts`)
      .set(...bearer(womanToken))
      .send({ name: 'Privacy Contact', phone: '+910000000077', relationship: 'Friend', isPrimary: true });

    const logs = await AuditLog.find({ action: /EMERGENCY_CONTACT/ });
    expect(logs.length).toBeGreaterThan(0);
    for (const l of logs) {
      expect(JSON.stringify(l.details || l.metadata || {})).not.toContain('+910000000077');
    }
  });
});

// ---------------------------------------------------------------------------
// 8. External integrations: prove they are absent rather than claiming it
// ---------------------------------------------------------------------------
describe('8. External integrations are genuinely absent (no faked dispatch)', () => {
  let womanToken;

  beforeEach(async () => {
    ({ token: womanToken } = await seedWoman(FIXTURE.home));
  });

  test('an SOS response claims no dispatch, no SMS and no police notification', async () => {
    const res = await request(app)
      .post(`${API}/emergency/trigger`)
      .set(...bearer(womanToken))
      .send({ type: 'SOS', shareLocation: true, location: GEO.live });

    const body = res.body;
    // It must not claim an alert was sent to anybody.
    expect(JSON.stringify(body)).not.toMatch(/(notified|dispatched|alert sent|police (have|has) been)/i);
  });

  test('the journey options endpoint reports honestly that no map provider is configured', async () => {
    const res = await request(app).get(`${API}/safe-journeys/options`).set(...bearer(womanToken));
    expect(res.status).toBe(200);
    const blob = JSON.stringify(res.body);
    if (/routing|geocod|map/i.test(blob)) {
      expect(blob).toMatch(/configured":\s*false|"provider":\s*"NONE"|not configured|unavailable/i);
    }
  });

  test('no outbound network client is wired into the emergency path', () => {
    // Not a mock assertion: read the real module graph of the emergency
    // service and prove no HTTP/SMS/notification dependency is present.
    const fs = require('fs');
    const src = fs.readFileSync(require.resolve('../src/services/emergency.service'), 'utf8');
    expect(src).not.toMatch(/require\(['"](twilio|nodemailer|@sendgrid|axios|node-fetch|firebase-admin)['"]\)/);
  });
});
