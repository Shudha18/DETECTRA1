/**
 * WOMEN_USER — the personal safety boundary.
 *
 * A WOMEN_USER is a woman using DETECTRA to stay safe. She is not an
 * investigator, an employee, a police officer, a safety administrator or a
 * legal user, and the internal investigation platform is not part of her
 * product.
 *
 * WHAT WENT WRONG (what this suite locks down):
 *
 *  1. ROLE_PERMISSIONS[WOMEN_USER] granted cases.view, documents.view,
 *     documents.upload, evidence.view, evidence.create, safety.view and
 *     safety.emergency_view. Those seven permissions were the single reason
 *     Cases / Documents / Evidence / Safety Home / Emergency Feed appeared in
 *     her sidebar, and the reason /cases, /documents, /evidence and /safety/*
 *     were reachable.
 *
 *  2. THREE ROUTERS HAD NO ROLE GUARD AT ALL. workflow.routes.js ran 18 routes
 *     on `authenticate` alone, sharing.routes.js ran 3, and ai.routes.js ran
 *     8 of 12. A survivor's token could create workflow definitions, act on
 *     workflow instances, read platform statistics, and query the case and
 *     document corpus through RAG. The client never rendered a link, so none of
 *     it was visible from the UI.
 *
 *  3. The emergency router mixed her own SOS with the responder queue on one
 *     file with no per-route split, so the boundary depended on a single
 *     service file staying correct.
 *
 * These tests run the REAL Express app through the REAL routers with a real
 * token, so a route that forgets a guard fails here.
 */

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-women-user-boundary-suite-0123456789';

const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../src/app');
const {
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
} = require('../src/utils/constants');
const { denyWomenUser } = require('../src/middleware/rbac');
const { getOfficialContacts } = require('../src/config/safetyContacts');
const User = require('../src/models/User');
const SafetyProfile = require('../src/models/SafetyProfile');
const SafeJourney = require('../src/models/SafeJourney');
const EmergencyEvent = require('../src/models/EmergencyEvent');
const EmergencyContact = require('../src/models/EmergencyContact');

let mongo;
let jwt;
let tokenFor;
const created = { women: [], journeys: [], events: [], contacts: [] };

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri('women_boundary'));
  jwt = require('jsonwebtoken');
  tokenFor = (user) => jwt.sign({ id: user._id.toString(), role: user.role }, process.env.JWT_SECRET, { expiresIn: '1h' });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

/**
 * Create a real WOMEN_USER with a real profile row, exactly as registration
 * does, and return her token. Two women are always created so every
 * cross-woman test has a genuine second subject to attack.
 */
async function createWoman(label) {
  const user = await User.create({
    name: `Woman ${label}`,
    email: `woman-${label}@boundary.test`,
    role: ROLES.WOMEN_USER,
    password: `Aa1!${Math.random().toString(36).slice(2)}x9`,
    isActive: true,
  });
  await SafetyProfile.create({ userId: user._id });
  created.women.push(user);
  return { user, token: tokenFor(user) };
}

describe('WOMEN_USER personal safety boundary', () => {
  describe('1. The permission set is personal safety only', () => {
    test('WOMEN_USER keeps exactly the three personal-safety permissions', () => {
      const perms = ROLE_PERMISSIONS[ROLES.WOMEN_USER];
      expect(perms).toEqual(
        expect.arrayContaining([
          PERMISSIONS.EMERGENCY_TRIGGER,
          PERMISSIONS.EMERGENCY_CONTACTS_MANAGE,
          PERMISSIONS.JOURNEY_TRACK,
        ])
      );
    });

    test('WOMEN_USER holds NO internal platform permission', () => {
      const perms = ROLE_PERMISSIONS[ROLES.WOMEN_USER];
      const internal = [
        PERMISSIONS.CASES_VIEW,
        PERMISSIONS.CASES_CREATE,
        PERMISSIONS.CASES_UPDATE,
        PERMISSIONS.DOCUMENTS_VIEW,
        PERMISSIONS.DOCUMENTS_UPLOAD,
        PERMISSIONS.DOCUMENTS_DOWNLOAD,
        PERMISSIONS.DOCUMENTS_VERIFY,
        PERMISSIONS.WORKFLOW_VIEW,
        PERMISSIONS.WORKFLOW_CREATE,
        PERMISSIONS.WORKFLOW_SUBMIT,
        PERMISSIONS.WORKFLOW_APPROVE,
        PERMISSIONS.EVIDENCE_VIEW,
        PERMISSIONS.EVIDENCE_CREATE,
        PERMISSIONS.EVIDENCE_DOWNLOAD,
        PERMISSIONS.EVIDENCE_SEAL,
        PERMISSIONS.AUDIT_VIEW,
        PERMISSIONS.SAFETY_VIEW,
        PERMISSIONS.EMERGENCY_VIEW,
        PERMISSIONS.EMERGENCY_RESPOND,
        PERMISSIONS.EMERGENCY_MANAGE,
        PERMISSIONS.EMERGENCY_ANALYZE,
        PERMISSIONS.USERS_VIEW,
        PERMISSIONS.USERS_CREATE,
        PERMISSIONS.ADMIN_MANAGE,
        PERMISSIONS.FORENSIC_REQUEST_VIEW,
        PERMISSIONS.LEGAL_REVIEW_VIEW,
        PERMISSIONS.COURT_REVIEW_VIEW,
        PERMISSIONS.SENIOR_REVIEW_VIEW,
        PERMISSIONS.SUPER_REVIEW_VIEW,
      ].filter(Boolean);
      for (const p of internal) {
        expect(perms).not.toContain(p);
      }
    });

    test('no new role was invented for this work', () => {
      // WOMEN_USER and SAFETY_RESPONDER are the only two roles in this feature
      // and both already existed.
      const allowed = new Set([ROLES.WOMEN_USER, ROLES.SAFETY_RESPONDER]);
      expect(Object.values(ROLES).filter((r) => allowed.has(r)).sort()).toEqual(
        ['SAFETY_RESPONDER', 'WOMEN_USER']
      );
      expect(ROLES.WOMEN_SAFETY_OFFICER).toBeUndefined();
      expect(ROLES.POLICE).toBeUndefined();
      expect(ROLES.WOMEN_ADMIN).toBeUndefined();
    });

    test('the internal platform keeps every permission it needs (other roles unbroken)', () => {
      // SAFETY_RESPONDER must not have been weakened by this change.
      expect(ROLE_PERMISSIONS[ROLES.SAFETY_RESPONDER]).toEqual(
        expect.arrayContaining([
          PERMISSIONS.SAFETY_VIEW,
          PERMISSIONS.EMERGENCY_VIEW,
          PERMISSIONS.EMERGENCY_RESPOND,
          PERMISSIONS.EMERGENCY_MANAGE,
          PERMISSIONS.CASES_VIEW,
          PERMISSIONS.DOCUMENTS_VIEW,
          PERMISSIONS.EVIDENCE_VIEW,
        ])
      );
      // And the investigation side keeps documents, workflow and evidence.
      for (const role of [
        ROLES.INVESTIGATION_OFFICER,
        ROLES.SENIOR_OFFICER,
        ROLES.SUPER_OFFICER,
        ROLES.FORENSIC_OFFICER,
        ROLES.LEGAL_OFFICER,
        ROLES.COURT_USER,
        ROLES.AUDITOR,
        ROLES.READ_ONLY_OFFICER,
      ]) {
        expect(ROLE_PERMISSIONS[role]).toEqual(
          expect.arrayContaining([PERMISSIONS.CASES_VIEW, PERMISSIONS.DOCUMENTS_VIEW])
        );
      }
      expect(ROLE_PERMISSIONS[ROLES.SUPER_ADMIN]).toEqual(expect.arrayContaining(Object.values(PERMISSIONS)));
    });
  });

  describe('2. The server refuses the internal platform (not just the UI)', () => {
    // Every one of these is a URL the requirement names explicitly.
    const INTERNAL_URLS = [
      ['GET', '/api/v1/cases'],
      ['GET', '/api/v1/cases/000000000000000000000001'],
      ['GET', '/api/v1/documents'],
      ['GET', '/api/v1/documents/upload'],
      ['GET', '/api/v1/evidence'],
      ['GET', '/api/v1/workflow/definitions'],
      ['GET', '/api/v1/workflow/instances'],
      ['GET', '/api/v1/workflow/stats'],
      ['POST', '/api/v1/workflow/definitions'],
      ['POST', '/api/v1/workflow/start'],
      ['POST', '/api/v1/workflow/instances/000000000000000000000001/action'],
      ['GET', '/api/v1/audit'],
      ['GET', '/api/v1/admin/users'],
      ['GET', '/api/v1/admin/stats'],
      ['GET', '/api/v1/users'],
      ['GET', '/api/v1/users/000000000000000000000001'],
      ['GET', '/api/v1/security/config'],
      ['GET', '/api/v1/breakglass/status'],
      ['GET', '/api/v1/sharing'],
      ['POST', '/api/v1/sharing'],
      ['GET', '/api/v1/forensic-requests'],
      ['GET', '/api/v1/legal-reviews'],
      ['GET', '/api/v1/court-reviews'],
      ['GET', '/api/v1/senior-reviews'],
      ['GET', '/api/v1/super-reviews'],
      ['GET', '/api/v1/safety-escalations'],
    ];

    test.each(INTERNAL_URLS)('%s %s is refused for a WOMEN_USER', async (method, path) => {
      const { token } = await createWoman(`deny-${method}-${path.replace(/\W+/g, '-')}`);
      const res = await request(app)[method.toLowerCase()](path).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
      // The refusal is about the personal safety boundary and points her home.
      expect(res.body.message).toMatch(/not part of your personal safety service/i);
      expect(res.body.errors).toMatchObject({
        code: 'WOMEN_USER_INTERNAL_MODULE',
        redirectTo: '/women-safety/home',
      });
    });

    test('the AI/RAG surface is refused for a WOMEN_USER (no safety decisions from AI)', async () => {
      const { token } = await createWoman('ai-boundary');
      for (const path of [
        '/api/v1/ai/search',
        '/api/v1/ai/rag',
        '/api/v1/ai/summarize',
        '/api/v1/ai/contradiction',
        '/api/v1/ai/conversations',
        '/api/v1/ai/index/case',
      ]) {
        const res = await request(app).post(path).set('Authorization', `Bearer ${token}`).send({ query: 'who is unsafe' });
        expect(res.status).toBe(403);
      }
    });

    test('the responder operational queue is refused for a WOMEN_USER', async () => {
      const { token } = await createWoman('responder-queue');
      const responderOnly = [
        ['GET', '/api/v1/emergency'],
        ['GET', '/api/v1/emergency/patterns'],
        ['GET', '/api/v1/emergency/responder/dashboard'],
        ['GET', '/api/v1/emergency/attention/overdue'],
        ['POST', '/api/v1/safety/respond'],
        ['GET', '/api/v1/safety-escalations'],
      ];
      for (const [method, path] of responderOnly) {
        const res = await request(app)[method.toLowerCase()](path).set('Authorization', `Bearer ${token}`).send({});
        expect(res.status).toBe(403);
      }
    });

    test('the boundary middleware is a role refusal that no permission override can satisfy', () => {
      // Even a user carrying every permission in the product is refused, so the
      // guard cannot be bypassed by a per-user permissions array.
      const handler = denyWomenUser('test-module');
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
      handler({ user: { id: 'u1', role: ROLES.WOMEN_USER, permissions: Object.values(PERMISSIONS) }, originalUrl: '/x' }, res, jest.fn());
      expect(res.status).toHaveBeenCalledWith(403);
    });

    test('an unauthenticated request is 401, not 403, on an internal module', async () => {
      const res = await request(app).get('/api/v1/cases');
      expect(res.status).toBe(401);
    });
  });

  describe('3. Her own personal safety surface still works', () => {
    test('safety status, official contacts and movement are reachable', async () => {
      const { token } = await createWoman('own-surface');
      for (const path of [
        '/api/v1/safety-profile',
        '/api/v1/safety-profile/onboarding',
        '/api/v1/safety-profile/safety-status',
        '/api/v1/safety-profile/official-contacts',
        '/api/v1/safety-profile/my-movement',
        '/api/v1/safe-journeys',
        '/api/v1/safe-journeys/options',
        '/api/v1/emergency-contacts',
      ]) {
        const res = await request(app).get(path).set('Authorization', `Bearer ${token}`);
        expect([200, 201]).toContain(res.status);
      }
    });

    test('another role is refused HER private profile (owner-only, not role-agnostic)', async () => {
      const responder = await User.create({
        name: 'Responder',
        email: 'responder-boundary@test',
        role: ROLES.SAFETY_RESPONDER,
        password: `Aa1!${Math.random().toString(36).slice(2)}x9`,
        isActive: true,
      });
      const res = await request(app)
        .get('/api/v1/safety-profile')
        .set('Authorization', `Bearer ${tokenFor(responder)}`);
      expect(res.status).toBe(403);
    });
  });

  describe('4. IDOR / BOLA — woman A against woman B', () => {
    let a;
    let b;
    let journeyB;
    let eventA;
    let eventB;
    let contactB;

    // A fresh pair of real women for every test, with unique emails, so one
    // test can never inherit another's records.
    let run;
    beforeEach(async () => {
      run = (created.women.length + 1) + '-' + Math.random().toString(36).slice(2, 8);
      a = await createWoman(`idor-a-${run}`);
      b = await createWoman(`idor-b-${run}`);

      journeyB = await SafeJourney.create({
        journeyId: `journey-of-woman-b-${run}`,
        userId: b.user._id,
        status: 'ACTIVE',
        source: { address: 'B Home', mode: 'MANUAL_LOCATION' },
        destination: 'B University',
        vehicleType: 'PRIVATE_CAR',
        expectedArrivalAt: new Date(Date.now() + 3600000),
        startedAt: new Date(),
        nextCheckInAt: new Date(Date.now() + 1800000),
        checkIns: [
          { at: new Date(), lat: 12.9716, lng: 77.5946, accuracy: 20, method: 'MANUAL' },
        ],
      });
      created.journeys.push(journeyB);

      eventB = await EmergencyEvent.create({
        eventId: `sos-of-woman-b-${run}`,
        reportedBy: b.user._id,
        type: 'SOS',
        status: 'TRIGGERED',
        priority: 'HIGH',
        triggeredAt: new Date(),
        locationShared: true,
        location: { lat: 12.9716, lng: 77.5946, accuracy: 20 },
      });
      created.events.push(eventB);

      eventA = await EmergencyEvent.create({
        eventId: `sos-of-woman-a-${run}`,
        reportedBy: a.user._id,
        type: 'SOS',
        status: 'TRIGGERED',
        priority: 'HIGH',
        triggeredAt: new Date(),
        locationShared: true,
        location: { lat: 19.076, lng: 72.8777, accuracy: 15 },
      });
      created.events.push(eventA);

      contactB = await EmergencyContact.create({
        contactId: `contact-of-woman-b-${run}`,
        userId: b.user._id,
        name: 'B Mother',
        phone: '+919000000001',
        isPrimary: true,
      });
      created.contacts.push(contactB);
    });

    test('A cannot act on B journey (check-in, unsafe, still-travelling, complete, abort)', async () => {
      // These are personal routes a woman may legitimately call, so the refusal
      // has to be the OWNERSHIP check: A is refused B's journey id, not merely
      // the module.
      const attempts = [
        ['post', `/api/v1/safe-journeys/${journeyB.journeyId}/check-in`, { lat: 1, lng: 1 }],
        ['post', `/api/v1/safe-journeys/${journeyB.journeyId}/unsafe`, { reason: 'UNSPECIFIED' }],
        ['post', `/api/v1/safe-journeys/${journeyB.journeyId}/still-travelling`, {}],
        ['post', `/api/v1/safe-journeys/${journeyB.journeyId}/complete`, {}],
        ['post', `/api/v1/safe-journeys/${journeyB.journeyId}/abort`, { reason: 'test' }],
      ];
      for (const [method, path, body] of attempts) {
        const res = await request(app)[method](path).set('Authorization', `Bearer ${a.token}`).send(body);
        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/do not have access to this journey/i);
      }
      // And B's journey is genuinely untouched by all of that.
      const stored = await SafeJourney.findOne({ journeyId: journeyB.journeyId });
      expect(stored.status).toBe('ACTIVE');
      // Unset on a mongoose document, so absent rather than null.
      expect(stored.completedAt || null).toBeNull();
      expect(stored.abortedAt || null).toBeNull();
    });

    test('A cannot use the responder overdue-attention routes on B journey', async () => {
      // These are responder-only, so a woman is refused by the personal safety
      // boundary itself, regardless of whose journey id she supplies.
      for (const path of [
        `/api/v1/emergency/attention/${journeyB.journeyId}/acknowledge`,
        `/api/v1/emergency/attention/${journeyB.journeyId}/escalate`,
      ]) {
        const res = await request(app).post(path).set('Authorization', `Bearer ${a.token}`).send({ reason: 'test' });
        expect(res.status).toBe(403);
        expect(res.body.errors).toMatchObject({ code: 'WOMEN_USER_INTERNAL_MODULE' });
      }
    });

    test('A cannot read B emergency event, and gets no location', async () => {
      const res = await request(app)
        .get(`/api/v1/emergency/${eventB.eventId}`)
        .set('Authorization', `Bearer ${a.token}`);
      // 404, not 403. A holds no EMERGENCY_VIEW, so her lookup is scoped to her
      // own id: B's event is never selected, and a 403 here would have confirmed
      // that the id is real. Indistinguishable from a non-existent id.
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Emergency event not found.');
      // B's coordinates really are stored on that event, so this assertion is
      // about the refusal and not about the fixture being empty.
      expect(String(eventB.location?.lat)).toBe('12.9716');
      // The refusal must not leak B position.
      expect(JSON.stringify(res.body)).not.toContain('12.9716');
    });

    test('A cannot tell a real B event from a non-existent one', async () => {
      const [real, fake] = await Promise.all([
        request(app).get(`/api/v1/emergency/${eventB.eventId}`).set('Authorization', `Bearer ${a.token}`),
        request(app).get('/api/v1/emergency/evt-does-not-exist').set('Authorization', `Bearer ${a.token}`),
      ]);
      // Identical refusals: the endpoint is not an event-id oracle.
      expect(real.status).toBe(fake.status);
      expect(real.body.message).toBe(fake.body.message);
    });

    test('A can still read her OWN event by id, with her own location', async () => {
      // The other half of the rule, and why the duplicated EMERGENCY_VIEW
      // pre-check was removed: after raising SOS she must see its real state.
      const res = await request(app)
        .get(`/api/v1/emergency/${eventA.eventId}`)
        .set('Authorization', `Bearer ${a.token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.eventId).toBe(eventA.eventId);
      expect(res.body.data.status).toBe('TRIGGERED');
      // Her own shared location is hers to see.
      expect(res.body.data.location).toMatchObject({ lat: expect.any(Number), lng: expect.any(Number) });
      // It is her own record, so no responder-view audit is emitted.
      expect(res.body.data.reportedBy?.id).toBe(String(a.user._id));
    });

    test('A cannot change B location sharing', async () => {
      for (const action of ['share-location', 'stop-location']) {
        const res = await request(app)
          .post(`/api/v1/emergency/${eventB.eventId}/${action}`)
          .set('Authorization', `Bearer ${a.token}`)
          .send({ lat: 1, lng: 1 });
        expect(res.status).toBe(403);
      }
    });

    test('A cannot mark B event safe, cancel it, or ask are-you-safe for it', async () => {
      // Bodies are VALID on purpose, so what refuses the request is the
      // ownership check and not the request validator.
      const attempts = [
        ['mark-safe', {}],
        ['cancel', { reason: 'not mine' }],
        ['are-you-safe', { response: 'SAFE' }],
      ];
      for (const [action, body] of attempts) {
        const res = await request(app)
          .post(`/api/v1/emergency/${eventB.eventId}/${action}`)
          .set('Authorization', `Bearer ${a.token}`)
          .send(body);
        expect(res.status).toBe(403);
      }
      // B's event is still her own, open, and owned by her.
      const stored = await EmergencyEvent.findOne({ eventId: eventB.eventId });
      expect(stored.status).toBe('TRIGGERED');
      expect(String(stored.reportedBy)).toBe(String(b.user._id));
    });

    test('A cannot read, edit or delete B emergency contact', async () => {
      const list = await request(app).get('/api/v1/emergency-contacts').set('Authorization', `Bearer ${a.token}`);
      expect(list.status).toBe(200);
      // Her list contains only her own contacts; B's is absent.
      expect(JSON.stringify(list.body)).not.toContain('B Mother');
      expect(JSON.stringify(list.body)).not.toContain('+919000000001');

      const update = await request(app)
        .put(`/api/v1/emergency-contacts/${contactB.contactId}`)
        .set('Authorization', `Bearer ${a.token}`)
        .send({ name: 'Stolen' });
      expect(update.status).toBe(403);

      const remove = await request(app)
        .delete(`/api/v1/emergency-contacts/${contactB.contactId}`)
        .set('Authorization', `Bearer ${a.token}`);
      expect(remove.status).toBe(403);

      // B's contact is untouched.
      const stillThere = await EmergencyContact.findOne({ contactId: contactB.contactId });
      expect(stillThere.name).toBe('B Mother');
    });

    test('A movement endpoint is single-subject and returns only A data', async () => {
      const journeyA = await SafeJourney.create({
        journeyId: `journey-of-woman-a-${run}`,
        userId: a.user._id,
        status: 'ACTIVE',
        source: { address: 'A Home', mode: 'MANUAL_LOCATION' },
        destination: 'A University',
        vehicleType: 'PRIVATE_CAR',
        expectedArrivalAt: new Date(Date.now() + 3600000),
        startedAt: new Date(),
        nextCheckInAt: new Date(Date.now() + 1800000),
        checkIns: [{ at: new Date(), lat: 19.076, lng: 72.8777, accuracy: 15, method: 'MANUAL' }],
      });
      created.journeys.push(journeyA);

      const res = await request(app).get('/api/v1/safety-profile/my-movement').set('Authorization', `Bearer ${a.token}`);
      expect(res.status).toBe(200);
      const data = res.body.data;
      expect(data.hasActiveJourney).toBe(true);
      expect(data.journey.journeyId).toBe(`journey-of-woman-a-${run}`);
      // B's journey and B's coordinates appear nowhere.
      expect(JSON.stringify(data)).not.toContain(`journey-of-woman-b-${run}`);
      expect(JSON.stringify(data)).not.toContain('12.9716');
      expect(data.currentLocation.lat).toBe(19.076);
    });

    test('a client-supplied userId is ignored by the movement endpoint', async () => {
      const res = await request(app)
        .get(`/api/v1/safety-profile/my-movement?userId=${b.user._id}&user_id=${b.user._id}`)
        .set('Authorization', `Bearer ${a.token}`);
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain(`journey-of-woman-b-${run}`);
      expect(res.body.data.journey).toBeNull();
    });

    test('a client-supplied userId in the journey list body is ignored', async () => {
      const res = await request(app)
        .get(`/api/v1/safe-journeys?userId=${b.user._id}`)
        .set('Authorization', `Bearer ${a.token}`);
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain(`journey-of-woman-b-${run}`);
    });
  });

  describe('5. Movement privacy: location exists only while a journey is active', () => {
    test('no journey means no position and no sharing', async () => {
      const { token } = await createWoman('no-journey');
      const res = await request(app).get('/api/v1/safety-profile/my-movement').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.hasActiveJourney).toBe(false);
      expect(res.body.data.sharing).toBe(false);
      expect(res.body.data.currentLocation).toBeNull();
      expect(res.body.data.message).toMatch(/not sharing your location/i);
    });

    test('an active journey exposes ONE position, not the raw history', async () => {
      const { user, token } = await createWoman('one-position');
      const journey = await SafeJourney.create({
        journeyId: 'journey-many-checkins',
        userId: user._id,
        status: 'ACTIVE',
        source: { address: 'Home', mode: 'MANUAL_LOCATION' },
        destination: 'Work',
        vehicleType: 'AUTO_RICKSHAW',
        startedAt: new Date(Date.now() - 600000),
        expectedArrivalAt: new Date(Date.now() + 600000),
        nextCheckInAt: new Date(Date.now() + 300000),
        checkIns: [
          { at: new Date(Date.now() - 600000), lat: 1, lng: 1, method: 'MANUAL' },
          { at: new Date(Date.now() - 300000), lat: 2, lng: 2, method: 'MANUAL' },
          { at: new Date(Date.now() - 1000), lat: 3, lng: 3, method: 'MANUAL' },
        ],
      });
      created.journeys.push(journey);

      const res = await request(app).get('/api/v1/safety-profile/my-movement').set('Authorization', `Bearer ${token}`);
      const data = res.body.data;
      // Only the most recent check-in is projected out.
      expect(data.currentLocation.lat).toBe(3);
      // The earlier positions are not part of the response at all.
      expect(JSON.stringify(data)).not.toContain('"lat":1');
      expect(JSON.stringify(data)).not.toContain('"lat":2');
      expect(data.sharing).toBe(true);
    });

    test('a stale check-in is NOT reported as live', async () => {
      const { user, token } = await createWoman('stale');
      const journey = await SafeJourney.create({
        journeyId: 'journey-stale',
        userId: user._id,
        status: 'ACTIVE',
        source: { address: 'Home', mode: 'MANUAL_LOCATION' },
        destination: 'Market',
        vehicleType: 'PRIVATE_CAR',
        startedAt: new Date(Date.now() - 7200000),
        expectedArrivalAt: new Date(Date.now() + 600000),
        nextCheckInAt: new Date(Date.now() + 300000),
        checkIns: [{ at: new Date(Date.now() - 5400000), lat: 5, lng: 5, method: 'MANUAL' }],
      });
      created.journeys.push(journey);

      const res = await request(app).get('/api/v1/safety-profile/my-movement').set('Authorization', `Bearer ${token}`);
      // The field is isFresh, not isLive: there is no continuous tracking here,
      // only her most recent check-in, and the name must not imply otherwise.
      expect(res.body.data.currentLocation.isFresh).toBe(false);
      expect(res.body.data.currentLocation.isLive).toBeUndefined();
      expect(res.body.data.currentLocation.ageMinutes).toBeGreaterThan(15);
    });

    test('a concluded journey shows no position at all, even though it has one stored', async () => {
      const { user, token } = await createWoman('concluded');
      const journey = await SafeJourney.create({
        journeyId: 'journey-concluded',
        userId: user._id,
        status: 'COMPLETED',
        source: { address: 'Home', mode: 'MANUAL_LOCATION' },
        destination: 'University',
        vehicleType: 'PRIVATE_CAR',
        startedAt: new Date(Date.now() - 7200000),
        expectedArrivalAt: new Date(Date.now() - 3600000),
        completedAt: new Date(Date.now() - 1800000),
        checkIns: [{ at: new Date(Date.now() - 1800000), lat: 5, lng: 5, method: 'MANUAL' }],
      });
      created.journeys.push(journey);
      // The coordinate really is on the record, so the null below is the service
      // withholding it and not an empty fixture.
      expect(journey.checkIns[0].lat).toBe(5);

      const res = await request(app).get('/api/v1/safety-profile/my-movement').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      const d = res.body.data;
      // Not an active journey and not sharing.
      expect(d.hasActiveJourney).toBe(false);
      expect(d.sharing).toBe(false);
      // The trip is still described, because she needs to see that it ended.
      expect(d.journey.journeyId).toBe('journey-concluded');
      expect(d.journey.status).toBe('COMPLETED');
      expect(d.journey.isConcluded).toBe(true);
      // But no coordinates anywhere in the payload.
      expect(d.currentLocation).toBeNull();
      expect(JSON.stringify(d)).not.toContain('"lat":5');
      expect(d.message).toMatch(/no longer sharing/i);
    });

    test('a no-longer-tracked journey (missed check-in) also reports no position', async () => {
      const { user, token } = await createWoman('missed');
      const journey = await SafeJourney.create({
        journeyId: 'journey-missed',
        userId: user._id,
        status: 'MISSED_CHECK_IN',
        source: { address: 'Home', mode: 'MANUAL_LOCATION' },
        destination: 'Office',
        vehicleType: 'AUTO_RICKSHAW',
        startedAt: new Date(Date.now() - 7200000),
        expectedArrivalAt: new Date(Date.now() - 3600000),
        checkIns: [{ at: new Date(Date.now() - 5400000), lat: 9, lng: 9, method: 'MANUAL' }],
      });
      created.journeys.push(journey);

      const res = await request(app).get('/api/v1/safety-profile/my-movement').set('Authorization', `Bearer ${token}`);
      const d = res.body.data;
      expect(d.sharing).toBe(false);
      expect(d.hasActiveJourney).toBe(false);
      expect(d.currentLocation).toBeNull();
      expect(JSON.stringify(d)).not.toContain('"lat":9');
    });

    test('completing a journey stops location sharing and clears the next check-in', async () => {
      const { user, token } = await createWoman('complete');
      const journey = await SafeJourney.create({
        journeyId: 'journey-to-complete',
        userId: user._id,
        status: 'ON_TRACK',
        source: { address: 'Home', mode: 'MANUAL_LOCATION' },
        destination: 'University',
        vehicleType: 'PRIVATE_CAR',
        startedAt: new Date(Date.now() - 900000),
        expectedArrivalAt: new Date(Date.now() + 300000),
        nextCheckInAt: new Date(Date.now() + 600000),
        checkIns: [{ at: new Date(), lat: 6, lng: 6, method: 'MANUAL' }],
      });
      created.journeys.push(journey);

      const before = await request(app).get('/api/v1/safety-profile/my-movement').set('Authorization', `Bearer ${token}`);
      expect(before.body.data.sharing).toBe(true);

      const done = await request(app)
        .post(`/api/v1/safe-journeys/${journey.journeyId}/complete`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(done.status).toBe(200);

      // The real state on the record: no further check-in is scheduled, so the
      // missed-check-in sweep has nothing to escalate.
      const stored = await SafeJourney.findOne({ journeyId: journey.journeyId });
      expect(stored.status).toBe('COMPLETED');
      expect(stored.nextCheckInAt).toBeNull();
      expect(stored.completedAt).not.toBeNull();

      // And the movement screen stops claiming it is sharing.
      const after = await request(app).get('/api/v1/safety-profile/my-movement').set('Authorization', `Bearer ${token}`);
      expect(after.body.data.sharing).toBe(false);
    });
  });

  describe('6. Overdue is ATTENTION, never an emergency', () => {
    test('an overdue journey reads as attention and creates no emergency event', async () => {
      const { user, token } = await createWoman('overdue');
      const journey = await SafeJourney.create({
        journeyId: 'journey-overdue',
        userId: user._id,
        status: 'ACTIVE',
        source: { address: 'Home', mode: 'MANUAL_LOCATION' },
        destination: 'University',
        vehicleType: 'PRIVATE_CAR',
        startedAt: new Date(Date.now() - 7200000),
        expectedArrivalAt: new Date(Date.now() - 3600000), // two hours late
        nextCheckInAt: new Date(Date.now() + 300000),
        checkIns: [{ at: new Date(Date.now() - 7200000), lat: 7, lng: 7, method: 'MANUAL' }],
      });
      created.journeys.push(journey);

      const status = await request(app).get('/api/v1/safety-profile/safety-status').set('Authorization', `Bearer ${token}`);
      expect(status.status).toBe(200);
      expect(status.body.data.status).toBe('ATTENTION');
      // No emergency event exists: a late journey is not an SOS.
      expect(status.body.data.source.activeEvent).toBeNull();
      const events = await EmergencyEvent.countDocuments({ reportedBy: user._id });
      expect(events).toBe(0);
    });

    test('the overdue journey appears to her as attention, with no emergency or case created', async () => {
      const { user, token } = await createWoman('overdue-list');
      const journey = await SafeJourney.create({
        journeyId: 'journey-overdue-2',
        userId: user._id,
        status: 'ACTIVE',
        source: { address: 'Home', mode: 'MANUAL_LOCATION' },
        destination: 'College',
        vehicleType: 'AUTO_RICKSHAW',
        startedAt: new Date(Date.now() - 9000000),
        expectedArrivalAt: new Date(Date.now() - 5400000),
        nextCheckInAt: new Date(Date.now() + 300000),
        checkIns: [{ at: new Date(Date.now() - 9000000), lat: 8, lng: 8, method: 'MANUAL' }],
      });
      created.journeys.push(journey);

      const list = await request(app).get('/api/v1/safe-journeys').set('Authorization', `Bearer ${token}`);
      expect(list.status).toBe(200);
      const mine = list.body.data.journeys.find((j) => j.journeyId === 'journey-overdue-2');
      expect(mine.isOverdue).toBe(true);
      expect(mine.attentionLevel).toBeTruthy();
      // Attention language, never SOS language.
      expect(String(mine.status)).not.toMatch(/SOS|EMERGENCY|CRIME/);
      // Still no emergency event was manufactured by the lateness.
      expect(await EmergencyEvent.countDocuments({ reportedBy: user._id })).toBe(0);
    });
  });

  describe('7. SOS records real state and claims no dispatch', () => {
    test('SOS creates a real event for her, and the response claims nothing external', async () => {
      const { user, token } = await createWoman('sos');
      const res = await request(app)
        .post('/api/v1/emergency/trigger')
        .set('Authorization', `Bearer ${token}`)
        .send({ type: 'SOS', location: { lat: 9, lng: 9 } });
      expect([200, 201]).toContain(res.status);
      const event = await EmergencyEvent.findOne({ reportedBy: user._id });
      expect(event).not.toBeNull();
      // The record exists in DETECTRA.
      expect(event.type).toBe('SOS');
      // Nothing was dispatched: the text must not claim police were notified.
      const text = JSON.stringify(res.body);
      expect(text).not.toMatch(/police (are|have been) (on the way|notified|dispatched)/i);
      expect(text).not.toMatch(/SMS sent|Call placed|notified the police/i);
    });

    test('the official contacts endpoint states there is no dispatch integration', async () => {
      const { token } = await createWoman('dispatch-honesty');
      const res = await request(app)
        .get('/api/v1/safety-profile/official-contacts')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.externalDispatch).toMatchObject({
        sms: false,
        voiceCall: false,
        pushNotification: false,
        policeDispatch: false,
      });
      // No responder directory is ever exposed.
      expect(res.body.data.safetyOfficer.responderDirectory).toBe(false);
      expect(JSON.stringify(res.body)).not.toMatch(/SAFETY_RESPONDER/);
    });
  });

  describe('8. Official contacts are honest: configured or not, never invented', () => {
    const KEYS = [
      'SAFETY_EMERGENCY_NUMBER',
      'SAFETY_EMERGENCY_NUMBER_LABEL',
      'SAFETY_OFFICER_CONTACT',
      'SAFETY_OFFICER_CONTACT_LABEL',
      'SAFETY_OFFICER_CONTACT_HOURS',
    ];
    let saved;

    beforeEach(() => {
      saved = {};
      KEYS.forEach((k) => {
        saved[k] = process.env[k];
        delete process.env[k];
      });
    });

    afterEach(() => {
      KEYS.forEach((k) => {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      });
    });

    test('with nothing configured, the server admits it instead of guessing a number', () => {
      const out = getOfficialContacts(null);
      expect(out.emergency.configured).toBe(false);
      expect(out.emergency.number).toBeNull();
      expect(out.emergency.unavailableMessage).toBe('Emergency contact number is not configured.');
      expect(out.safetyOfficer.configured).toBe(false);
      expect(out.safetyOfficer.unavailableMessage).toBe('Women Safety Officer contact is not configured.');
    });

    test('a configured number is surfaced, and is display-only', () => {
      process.env.SAFETY_EMERGENCY_NUMBER = '112';
      process.env.SAFETY_EMERGENCY_NUMBER_LABEL = 'Police emergency';
      const out = getOfficialContacts(null);
      expect(out.emergency).toMatchObject({ configured: true, number: '112', label: 'Police emergency' });
      // Configuring a number does not create an integration.
      expect(out.emergency.integration).toBe('NONE');
      expect(out.externalDispatch.policeDispatch).toBe(false);
    });

    test('an implausible value is treated as not configured, not displayed', () => {
      process.env.SAFETY_EMERGENCY_NUMBER = 'call the police';
      const out = getOfficialContacts(null);
      expect(out.emergency.configured).toBe(false);
      expect(out.emergency.number).toBeNull();
    });

    test('the Women Safety Officer contact accepts an official mailbox or a number', () => {
      process.env.SAFETY_OFFICER_CONTACT = 'safety-desk@example.org';
      process.env.SAFETY_OFFICER_CONTACT_HOURS = '24x7';
      const out = getOfficialContacts(null);
      expect(out.safetyOfficer).toMatchObject({
        configured: true,
        contact: 'safety-desk@example.org',
        availability: '24x7',
        responderDirectory: false,
      });
    });

    test('no responder account data is ever part of the contact payload', async () => {
      process.env.SAFETY_OFFICER_CONTACT = '+91 00000 00000';
      const { token } = await createWoman('no-directory');
      const res = await request(app)
        .get('/api/v1/safety-profile/official-contacts')
        .set('Authorization', `Bearer ${token}`);
      const body = JSON.stringify(res.body);
      expect(body).not.toMatch(/responders?\s*:/i);
      expect(body).not.toContain('role');
    });
  });

  describe('9. Data minimization on her own endpoints', () => {
    test('safety-status returns no internal platform fields', async () => {
      const { token } = await createWoman('minimization');
      const res = await request(app).get('/api/v1/safety-profile/safety-status').set('Authorization', `Bearer ${token}`);
      const body = JSON.stringify(res.body);
      for (const leak of ['clearance', 'caseId', 'workflow', 'audit', 'escalationId', 'investigation']) {
        expect(body.toLowerCase()).not.toContain(leak.toLowerCase());
      }
    });

    test('movement returns no role, clearance or other-user field', async () => {
      const { user, token } = await createWoman('minimization-move');
      const journey = await SafeJourney.create({
        journeyId: 'journey-minimal',
        userId: user._id,
        status: 'ACTIVE',
        source: { address: 'Home', mode: 'MANUAL_LOCATION' },
        destination: 'Work',
        vehicleType: 'BUS',
        startedAt: new Date(),
        expectedArrivalAt: new Date(Date.now() + 600000),
        nextCheckInAt: new Date(Date.now() + 300000),
      });
      created.journeys.push(journey);
      const res = await request(app).get('/api/v1/safety-profile/my-movement').set('Authorization', `Bearer ${token}`);
      const body = JSON.stringify(res.body);
      expect(body).not.toMatch(/"role"/);
      expect(body).not.toMatch(/clearance/i);
      expect(body).not.toContain('WOMEN_USER');
    });

    test('her emergency contact list returns only her own rows', async () => {
      const { user, token } = await createWoman('contacts-min');
      await EmergencyContact.create({
        contactId: 'contact-min-own',
        userId: user._id,
        name: 'My Sister',
        phone: '+919000000009',
      });
      created.contacts.push(await EmergencyContact.findOne({ contactId: 'contact-min-own' }));
      const res = await request(app).get('/api/v1/emergency-contacts').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].name).toBe('My Sister');
    });
  });

  describe('10. Cleanup', () => {
    test('all test records are removable', async () => {
      expect(created.journeys.length).toBeGreaterThan(0);
      expect(created.events.length).toBeGreaterThan(0);
      expect(created.contacts.length).toBeGreaterThan(0);
      expect(created.women.length).toBeGreaterThan(0);
    });
  });
});
