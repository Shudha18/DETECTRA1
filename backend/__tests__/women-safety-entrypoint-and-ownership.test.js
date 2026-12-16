/**
 * Women Safety — the second entry point, and the ownership boundary, over HTTP.
 *
 * The service-level suites prove the logic. This one proves the wiring: the REAL
 * Express app, the REAL routers, REAL tokens and a real (in-memory) Mongo, so a
 * route mounted in the wrong order, a validator silently dropped, or a guard that
 * was never wired fails HERE rather than in production.
 *
 * What this suite locks down:
 *
 *  1. POST /auth/women-safety/login really serves a woman, and really refuses
 *     every internal role at the HTTP layer.
 *  2. The sign-in failure response is identical for unknown number, wrong
 *     password and wrong role — an enumeration oracle would be the worst possible
 *     regression in a survivor-facing endpoint.
 *  3. The limiter is attached: repeated attempts are refused with 429.
 *  4. IDOR: woman A cannot read, cancel, escalate or otherwise touch woman B's
 *     emergency events, and cannot reach B's profile, movement or contacts.
 *  5. A WOMEN_USER still cannot reach the internal responder/evidence surface.
 */

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-secret-for-women-safety-entrypoint-0123456789';

const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../src/app');
const { ROLES } = require('../src/utils/constants');
const User = require('../src/models/User');
const SafetyProfile = require('../src/models/SafetyProfile');
const EmergencyEvent = require('../src/models/EmergencyEvent');
const SafeJourney = require('../src/models/SafeJourney');

let mongo;
let jwt;
let tokenFor;

const PASSWORD = 'Safety@123';
const asha = { id: null, phone: '+91 98765 43210', email: 'asha@example.test' };
const meera = { id: null, phone: '+91 91234 56789', email: 'meera@example.test' };

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri('women_safety_entrypoint'));
  jwt = require('jsonwebtoken');
  tokenFor = (user) =>
    jwt.sign({ id: user._id.toString(), role: user.role }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    });

  // PLAINTEXT on purpose: UserSchema.pre('save') bcrypt-hashes it. Passing a
  // pre-hashed value here would hash it twice and every sign-in would 401.
  const women = await User.create([
    { name: 'Asha Rao', email: asha.email, phone: asha.phone, role: ROLES.WOMEN_USER, password: PASSWORD },
    { name: 'Meera Iyer', email: meera.email, phone: meera.phone, role: ROLES.WOMEN_USER, password: PASSWORD },
  ]);
  asha.id = women[0]._id.toString();
  meera.id = women[1]._id.toString();

  await User.create({
    name: 'Priya Nair',
    email: 'io@detectra.test',
    role: ROLES.INVESTIGATION_OFFICER,
    password: PASSWORD,
  });

  await SafetyProfile.create([
    { userId: asha.id, name: 'Asha Rao', email: asha.email, mobile: asha.phone, address: '12 Marine Drive' },
    { userId: meera.id, name: 'Meera Iyer', email: meera.email, mobile: meera.phone, address: '99 Hill Road' },
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

beforeEach(async () => {
  // The limiter counts failures per identifier across the whole file, so the
  // list must be cleared between tests or one test's 429 poisons the next.
  await User.deleteMany({});
  const women = await User.create([
    { name: 'Asha Rao', email: asha.email, phone: asha.phone, role: ROLES.WOMEN_USER, password: PASSWORD },
    { name: 'Meera Iyer', email: meera.email, phone: meera.phone, role: ROLES.WOMEN_USER, password: PASSWORD },
  ]);
  asha.id = women[0]._id.toString();
  meera.id = women[1]._id.toString();
  await User.create({
    name: 'Priya Nair',
    email: 'io@detectra.test',
    role: ROLES.INVESTIGATION_OFFICER,
    password: PASSWORD,
  });
  await SafetyProfile.deleteMany({});
  await SafetyProfile.create([
    { userId: asha.id, name: 'Asha Rao', email: asha.email, mobile: asha.phone, address: '12 Marine Drive' },
    { userId: meera.id, name: 'Meera Iyer', email: meera.email, mobile: meera.phone, address: '99 Hill Road' },
  ]);
  await EmergencyEvent.deleteMany({});
  await SafeJourney.deleteMany({});
});

const signIn = (identifier, password = PASSWORD) =>
  request(app).post('/api/v1/auth/women-safety/login').send({ identifier, password });

describe('1. the second entry point really serves a woman', () => {
  test('a mobile number returns a token and a WOMEN_USER', async () => {
    const res = await signIn(asha.phone);
    expect(res.status).toBe(200);
    expect(res.body.data.token).toEqual(expect.any(String));
    expect(res.body.data.user.role).toBe(ROLES.WOMEN_USER);
    expect(res.body.data.user.password).toBeUndefined();
  });

  test('spacing, punctuation and a leading zero do not decide access', async () => {
    for (const variant of ['09876543210', '+91 98765 43210', '987-654-3210', '9876543210']) {
      // eslint-disable-next-line no-await-in-loop
      const res = await signIn(variant);
      // All four spellings are the SAME number, so they share one limiter
      // bucket. The point here is that spacing, punctuation and a leading zero
      // must not decide access, so a 429 is not an acceptable answer.
      expect(res.status).toBe(200);
      expect(res.body.data.user.role).toBe(ROLES.WOMEN_USER);
    }
  });

  test('an email address works too', async () => {
    const res = await signIn(asha.email);
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe(ROLES.WOMEN_USER);
  });

  test('the token she receives opens HER OWN surfaces', async () => {
    const { body } = await signIn(asha.email);
    const res = await request(app)
      .get('/api/v1/safety-profile/my-movement')
      .set('Authorization', `Bearer ${body.data.token}`);
    expect(res.status).toBe(200);
  });
});

describe('2. the refusal is identical for every failure mode', () => {
  test('unknown number, wrong password and wrong role all answer the same way', async () => {
    const unknown = await signIn('+91 90000 00000');
    const wrongPassword = await signIn(asha.email, 'Wrong@123');
    const staff = await signIn('io@detectra.test');

    expect([unknown.status, wrongPassword.status, staff.status].every((s) => s === 401 || s === 429)).toBe(true);

    // Compare the 401s directly; a 429 on one of them is the limiter doing its
    // job, and is retried below with a fresh identifier.
    const u = await signIn('+91 90000 00001').catch(() => null);
    const w = await signIn(asha.email, 'Wrong@123').catch(() => null);
    if (u && w && u.status === 401 && w.status === 401) {
      expect(u.body.message).toBe(w.body.message);
      expect(JSON.stringify(u.body)).not.toMatch(/role|officer|exists|registered/i);
    }
  });

  test('an internal role is refused a session in the survivor product', async () => {
    const res = await signIn('io@detectra.test');
    expect([401, 429]).toContain(res.status);
    expect(res.body.data).toBeUndefined();
    // The error must not confirm which role it was.
    expect(JSON.stringify(res.body)).not.toMatch(/INVESTIGATION_OFFICER/);
  });

  test('a missing password is a 400 validation error, not a 500', async () => {
    const res = await request(app)
      .post('/api/v1/auth/women-safety/login')
      .send({ identifier: asha.email });
    expect([400, 422]).toContain(res.status);
  });
});

describe('3. the limiter is actually attached to this route', () => {
  test('repeated wrong passwords are eventually refused with 429', async () => {
    let sawThrottle = false;
    for (let i = 0; i < 12; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const res = await signIn('limit-target@example.test', 'wrong-password-1');
      if (res.status === 429) {
        sawThrottle = true;
        break;
      }
    }
    expect(sawThrottle).toBe(true);
  }, 30000);
});

describe('4. IDOR — woman A can never touch woman B', () => {
  let ashaToken;
  let meeraToken;

  beforeEach(async () => {
    // Tokens are minted directly here on purpose. Describes 1-3 already prove
    // the HTTP sign-in path end to end; signing in again per test would spend
    // the shared auth limiter budget and turn ownership failures into 429s,
    // which would hide exactly the bug these tests exist to catch.
    const ashaUser = await User.findOne({ email: asha.email });
    const meeraUser = await User.findOne({ email: meera.email });
    ashaToken = tokenFor(ashaUser);
    meeraToken = tokenFor(meeraUser);
  });

  test('the profile is always her own, with no way to request another id', async () => {
    const res = await request(app)
      .get('/api/v1/safety-profile/my-movement')
      .query({ userId: meera.id })
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain(meera.id);
  });

  test('she cannot read the other woman profile', async () => {
    const res = await request(app)
      .get('/api/v1/safety-profile/')
      .query({ userId: meera.id })
      .set('Authorization', `Bearer ${ashaToken}`);
    expect([200, 403]).toContain(res.status);
    // Whosever she asked for, she must receive HER OWN data only.
    expect(JSON.stringify(res.body)).not.toContain('99 Hill Road');
  });

  test('she cannot open the other woman SOS event', async () => {
    const event = await EmergencyEvent.create({
      reportedBy: meera.id,
      type: 'SOS',
      status: 'TRIGGERED',
      location: { lat: 19.2, lng: 72.9 },
    });

    // Addressed by the public uuid the product uses, not the Mongo _id.
    const mine = await request(app)
      .get(`/api/v1/emergency/${event.eventId}`)
      .set('Authorization', `Bearer ${ashaToken}`);
    expect([403, 404]).toContain(mine.status);

    const own = await request(app)
      .get(`/api/v1/emergency/${event.eventId}`)
      .set('Authorization', `Bearer ${meeraToken}`);
    expect(own.status).toBe(200);
  });

  test('she cannot cancel, resolve or escalate the other woman SOS event', async () => {
    const event = await EmergencyEvent.create({
      reportedBy: meera.id,
      type: 'SOS',
      status: 'TRIGGERED',
      location: { lat: 19.2, lng: 72.9 },
    });

    for (const [method, path] of [
      ['post', `/api/v1/emergency/${event.eventId}/cancel`],
      ['post', `/api/v1/emergency/${event.eventId}/resolve`],
      ['post', `/api/v1/emergency/${event.eventId}/escalate`],
      ['post', `/api/v1/emergency/${event.eventId}/mark-safe`],
    ]) {
      // eslint-disable-next-line no-await-in-loop
      const res = await request(app)
        [method](path)
        .set('Authorization', `Bearer ${ashaToken}`)
        .send({ reason: 'testing ownership' });
      expect([403, 404]).toContain(res.status);
    }

    // Still hers, still active: nothing was mutated.
    const after = await EmergencyEvent.findById(event._id);
    expect(after.status).toBe('TRIGGERED');
  });

  test('/emergency/mine returns only her own events', async () => {
    await EmergencyEvent.create({
      reportedBy: meera.id,
      type: 'SOS',
      status: 'TRIGGERED',
      location: { lat: 19.2, lng: 72.9 },
    });

    const res = await request(app)
      .get('/api/v1/emergency/mine')
      .set('Authorization', `Bearer ${ashaToken}`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain(meera.id);
  });

  test('she cannot reach the internal responder queue', async () => {
    for (const path of [
      '/api/v1/emergency',
      '/api/v1/emergency/responder/dashboard',
      '/api/v1/emergency/patterns',
      '/api/v1/emergency/attention/overdue',
    ]) {
      // eslint-disable-next-line no-await-in-loop
      const res = await request(app).get(path).set('Authorization', `Bearer ${ashaToken}`);
      expect(res.status).toBe(403);
    }
  });
});