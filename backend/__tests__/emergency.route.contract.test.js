// Route contract tests for Module 9 (Women Safety & Emergency Response).
// These mirror the workflow-page regression style: real express app + real
// validators/auth middleware, with the emergency service mocked so we can pin
// down the HTTP layer contract (401/403/400/201/200, JSON-with-message) and the
// ROUTE never deciding identity/priority/responderId for the client.

process.env.JWT_SECRET = 'ci-emergency-route-secret';

jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
  logNoWait: jest.fn(),
  getLogs: jest.fn().mockResolvedValue({ logs: [], pagination: { total: 0 } }),
  verifyIntegrity: jest.fn().mockResolvedValue({ ok: true }),
}));

jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
}));

jest.mock('../src/services/emergency.service', () => ({
  triggerEvent: jest.fn(),
  listEvents: jest.fn(),
  listMyEvents: jest.fn(),
  getEvent: jest.fn(),
  evaluateTimers: jest.fn(),
  patterns: jest.fn(),
  acknowledgeEvent: jest.fn(),
  respondEvent: jest.fn(),
  assignResponder: jest.fn(),
  escalateEvent: jest.fn(),
  markSafe: jest.fn(),
  resolveEvent: jest.fn(),
  cancelEvent: jest.fn(),
  shareLocation: jest.fn(),
  stopLocationShare: jest.fn(),
  areYouSafe: jest.fn(),
  generateAdvisory: jest.fn(),
  applyPriorityOverride: jest.fn(),
  addEvidence: jest.fn(),
  listEvidence: jest.fn(),
  listContacts: jest.fn(),
  createContact: jest.fn(),
  updateContact: jest.fn(),
  removeContact: jest.fn(),
  startJourney: jest.fn(),
  journeyOptions: jest.fn(),
  listJourneys: jest.fn(),
  checkInJourney: jest.fn(),
  completeJourney: jest.fn(),
  abortJourney: jest.fn(),
  reportUnsafe: jest.fn(),
  stillTravelling: jest.fn(),
  overdueAttention: jest.fn(),
  responderDashboard: jest.fn(),
  acknowledgeAttention: jest.fn(),
  escalateAttention: jest.fn(),
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../src/models/User');
const emergencyService = require('../src/services/emergency.service');
const { ROLES, ROLE_PERMISSIONS } = require('../src/utils/constants');

const eventShape = {
  _id: 'evt-1',
  eventId: 'emergency-1',
  type: 'SOS',
  status: 'TRIGGERED',
  priority: 'MEDIUM',
  reportedBy: { id: 'user-1' },
  anonymous: false,
};

const forbidden = (message) => {
  const err = new Error(message);
  err.statusCode = 403;
  throw err;
};

describe('Module 9 routes: HTTP contract', () => {
  let app;
  const authed = (role) => {
    const token = jwt.sign({ id: `user-${role}` }, process.env.JWT_SECRET, { algorithm: 'HS256' });
    User.findById.mockReturnValue({
      select: jest.fn().mockResolvedValue({
        role,
        permissions: ROLE_PERMISSIONS[role] || [],
        isActive: true,
      }),
    });
    return token;
  };

  beforeAll(() => {
    app = require('../src/app');
  });

  beforeEach(() => {
    jest.clearAllMocks();
    User.findById.mockReset();
  });

  describe('authentication and authorization envelope', () => {
    test('unauthenticated trigger → 401 JSON with message', async () => {
      const res = await request(app).post('/api/v1/emergency/trigger').send({ type: 'SOS' });
      expect(res.status).toBe(401);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body.message).toBeTruthy();
    });

    test('role without EMERGENCY_TRIGGER → 403 with the service message (server enforces)', async () => {
      const token = authed(ROLES.LEGAL_OFFICER);
      emergencyService.triggerEvent.mockImplementation(() =>
        forbidden('Insufficient permissions to raise an emergency. Contact support at your station if this is wrong.')
      );
      const res = await request(app)
        .post('/api/v1/emergency/trigger')
        .set('Authorization', `Bearer ${token}`)
        .send({ type: 'SOS' });
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Insufficient permissions to raise an emergency/);
      expect(emergencyService.triggerEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'SOS' }),
        expect.objectContaining({ role: ROLES.LEGAL_OFFICER }),
        expect.anything()
      );
    });

    test('role without EMERGENCY_VIEW listing → 403 JSON', async () => {
      const token = authed(ROLES.LEGAL_OFFICER);
      emergencyService.listEvents.mockImplementation(() =>
        forbidden('Insufficient permissions to view emergency reports.')
      );
      const res = await request(app).get('/api/v1/emergency').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Insufficient permissions to view emergency reports.');
    });
  });

  describe('Part 2: Safety Home + Emergency Feed HTTP contract', () => {
    test('feed status/type query params are forwarded to the service (backend-driven filters)', async () => {
      // The feed is the responder's response board. It used to be asserted with
      // a WOMEN_USER token because any role happened to reach it; a woman is
      // refused at the personal-safety boundary now, which is the correct
      // product behaviour and is asserted separately below.
      const token = authed(ROLES.SAFETY_RESPONDER);
      emergencyService.listEvents.mockResolvedValue({ events: [], total: 0, pagination: { page: 1, limit: 50, total: 0, pages: 0 } });

      const res = await request(app)
        .get('/api/v1/emergency?status=SAFE&type=SOS&page=2&limit=50')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.events).toEqual([]);
      expect(emergencyService.listEvents).toHaveBeenCalledWith(
        { status: 'SAFE', type: 'SOS' },
        { page: '2', limit: '50' },
        expect.objectContaining({ role: ROLES.SAFETY_RESPONDER }),
        expect.anything()
      );
    });

    test('empty feed is a real 200 empty array (no fabricated records)', async () => {
      const token = authed(ROLES.SAFETY_RESPONDER);
      emergencyService.listEvents.mockResolvedValue({ events: [], total: 0, pagination: { page: 1, limit: 50, total: 0, pages: 0 } });

      const res = await request(app).get('/api/v1/emergency').set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.events)).toBe(true);
      expect(res.body.data.events).toHaveLength(0);
    });

    test('a WOMEN_USER is refused the responder feed at the personal-safety boundary', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.listEvents.mockResolvedValue({ events: [], total: 0, pagination: { page: 1, limit: 50, total: 0, pages: 0 } });

      const res = await request(app).get('/api/v1/emergency').set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('This area is not part of your personal safety service.');
      expect(res.body.errors.code).toBe('WOMEN_USER_INTERNAL_MODULE');
      // The response board of other women's emergencies is never even queried.
      expect(emergencyService.listEvents).not.toHaveBeenCalled();
    });

    test('SAFETY_RESPONDER is authorized to load the response board feed', async () => {
      const token = authed(ROLES.SAFETY_RESPONDER);
      emergencyService.listEvents.mockResolvedValue({ events: [{ eventId: 'e-1', status: 'TRIGGERED' }], total: 1, pagination: { page: 1, limit: 50, total: 1, pages: 1 } });

      const res = await request(app).get('/api/v1/emergency').set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.events[0].eventId).toBe('e-1');
      expect(res.body.data.pagination.total).toBe(1);
    });

    test('IDOR: WOMEN_USER opening another user\u2019s event → 403 passed through from the server', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.getEvent.mockImplementation(() =>
        forbidden('You can only view your own emergency reports.')
      );

      const res = await request(app)
        .get('/api/v1/emergency/other-user-event')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('You can only view your own emergency reports.');
      expect(emergencyService.getEvent).toHaveBeenCalledWith('other-user-event', expect.anything(), expect.anything());
    });
  });

  describe('validation of client-supplied data', () => {
    test('invalid emergency type → 400', async () => {
      const token = authed(ROLES.WOMEN_USER);
      const res = await request(app)
        .post('/api/v1/emergency/trigger')
        .set('Authorization', `Bearer ${token}`)
        .send({ type: 'hacker-type' });
      expect(res.status).toBe(400);
      expect(emergencyService.triggerEvent).not.toHaveBeenCalled();
    });

    test('timer window outside 5-120 → 400', async () => {
      const token = authed(ROLES.WOMEN_USER);
      const res = await request(app)
        .post('/api/v1/emergency/trigger')
        .set('Authorization', `Bearer ${token}`)
        .send({ type: 'SOS', timerWindowMinutes: 999 });
      expect(res.status).toBe(400);
    });

    test('invalid latitude → 400 on share-location', async () => {
      const token = authed(ROLES.WOMEN_USER);
      const res = await request(app)
        .post('/api/v1/emergency/anything/share-location')
        .set('Authorization', `Bearer ${token}`)
        .send({ lat: 999, lng: 12 });
      expect(res.status).toBe(400);
    });

    test('are-you-safe response must be SAFE or NEED_HELP → 400', async () => {
      const token = authed(ROLES.WOMEN_USER);
      const res = await request(app)
        .post('/api/v1/emergency/anything/are-you-safe')
        .set('Authorization', `Bearer ${token}`)
        .send({ response: 'MAYBE' });
      expect(res.status).toBe(400);
    });

    test('assign requires a valid Mongo responderId → 400', async () => {
      const token = authed(ROLES.SENIOR_OFFICER);
      const res = await request(app)
        .post('/api/v1/emergency/anything/assign')
        .set('Authorization', `Bearer ${token}`)
        .send({ responderId: 'not-an-objectid' });
      expect(res.status).toBe(400);
      expect(emergencyService.assignResponder).not.toHaveBeenCalled();
    });
  });

  describe('success responses', () => {
    test('survivor triggers SOS → 201 with server-built event', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.triggerEvent.mockResolvedValue(eventShape);
      const res = await request(app)
        .post('/api/v1/emergency/trigger')
        .set('Authorization', `Bearer ${token}`)
        .send({ type: 'SOS', description: 'help' });
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.eventId).toBe('emergency-1');
      void eventShape;
    });

    test('contacts list is owner-scoped by route auth only (service decides)', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.listContacts.mockResolvedValue([]);
      const res = await request(app).get('/api/v1/emergency-contacts').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    test('journey start → 201', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.startJourney.mockResolvedValue({ journeyId: 'j-1', status: 'ACTIVE' });
      const res = await request(app)
        .post('/api/v1/safe-journeys')
        .set('Authorization', `Bearer ${token}`)
        .send({ destination: 'Central Station' });
      expect(res.status).toBe(201);
      expect(res.body.data.journeyId).toBe('j-1');
    });

    test('journey options are readable and report the real destination-search capability', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.journeyOptions.mockReturnValue({
        vehicleTypes: [{ value: 'WALK', label: 'Walking', vehicleNumberApplicable: false }],
        destinationSearch: { provider: 'NONE', configured: false, reason: 'not switched on' },
      });
      const res = await request(app).get('/api/v1/safe-journeys/options').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      // The client is told map search is off, so the UI cannot pretend otherwise.
      expect(res.body.data.destinationSearch.configured).toBe(false);
      expect(res.body.data.vehicleTypes.length).toBeGreaterThan(0);
    });

    test('journey options require authentication', async () => {
      const res = await request(app).get('/api/v1/safe-journeys/options');
      expect(res.status).toBe(401);
    });

    test('journey start rejects an over-long vehicle number or route note → 400', async () => {
      const token = authed(ROLES.WOMEN_USER);
      const long = 'A'.repeat(21);
      await request(app)
        .post('/api/v1/safe-journeys')
        .set('Authorization', `Bearer ${token}`)
        .send({ vehicleNumber: long });
      await request(app)
        .post('/api/v1/safe-journeys')
        .set('Authorization', `Bearer ${token}`)
        .send({ routeDetails: 'x'.repeat(301) });
      expect(emergencyService.startJourney).not.toHaveBeenCalled();
    });

    test('evidence upload uses multipart and requires a file field → 400 without one', async () => {
      const token = authed(ROLES.SAFETY_RESPONDER);
      const res = await request(app)
        .post('/api/v1/emergency/anything/evidence')
        .set('Authorization', `Bearer ${token}`)
        .field('title', 'shot')
        .field('evidenceType', 'SCREENSHOT');
      expect(res.status).toBe(400);
      expect(emergencyService.addEvidence).not.toHaveBeenCalled();
    });
  });

  describe('Part 3: SOS raising + emergency lifecycle HTTP contract', () => {
    test('malformed location (out-of-range latitude) on SOS trigger → 400 before the service runs', async () => {
      const token = authed(ROLES.WOMEN_USER);
      const res = await request(app)
        .post('/api/v1/emergency/trigger')
        .set('Authorization', `Bearer ${token}`)
        .send({ type: 'SOS', shareLocation: true, location: { lat: 999, lng: 72.87 } });
      expect(res.status).toBe(400);
      expect(emergencyService.triggerEvent).not.toHaveBeenCalled();
    });

    test('client-supplied userId cannot hijack identity — server binds SOS to the session user', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.triggerEvent.mockResolvedValue({ eventId: 'emergency-1', reportedBy: { id: 'user-WOMEN_USER' }, status: 'TRIGGERED' });
      const res = await request(app)
        .post('/api/v1/emergency/trigger')
        .set('Authorization', `Bearer ${token}`)
        .send({ type: 'SOS', userId: 'victim-other', reportedBy: 'victim-other' });
      expect(res.status).toBe(201);
      expect(res.body.data.reportedBy.id).toBe('user-WOMEN_USER');
      // The ROUTE forwards the body verbatim; identity is decided by the service.
      expect(emergencyService.triggerEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'SOS', userId: 'victim-other' }),
        expect.objectContaining({ role: ROLES.WOMEN_USER }),
        expect.anything()
      );
    });

    test('WOMEN_USER trying to officially resolve a SOS → 403 (manager-only, server enforced)', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.resolveEvent.mockImplementation(() =>
        forbidden('Insufficient permissions to resolve emergencies.')
      );
      const res = await request(app)
        .post('/api/v1/emergency/anything/resolve')
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      // The refusal is the personal-safety boundary: a woman cannot be in the
      // responder's resolve flow at all.
      expect(res.body.message).toBe('This area is not part of your personal safety service.');
      expect(res.body.errors.code).toBe('WOMEN_USER_INTERNAL_MODULE');
      expect(emergencyService.resolveEvent).not.toHaveBeenCalled();
    });

    test('SAFETY_RESPONDER acknowledges a triggered SOS → 200', async () => {
      const token = authed(ROLES.SAFETY_RESPONDER);
      emergencyService.acknowledgeEvent.mockResolvedValue({ eventId: 'emergency-1', status: 'ACKNOWLEDGED' });
      const res = await request(app)
        .post('/api/v1/emergency/emergency-1/acknowledge')
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('ACKNOWLEDGED');
      expect(emergencyService.acknowledgeEvent).toHaveBeenCalledWith(
        'emergency-1',
        expect.objectContaining({ role: ROLES.SAFETY_RESPONDER }),
        expect.anything()
      );
    });
  });

  describe('Part 4: Emergency contacts HTTP contract', () => {
    test('WOMEN_USER creates own contact → 201 (server identity; route never trusts body.userId)', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.createContact.mockResolvedValue({ contactId: 'contact-1', userId: 'user-WOMEN_USER', name: 'Mum', phone: '+919876543210' });
      const res = await request(app)
        .post('/api/v1/emergency-contacts')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Mum', phone: '+91 98765 43210', userId: 'victim-other' });
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.userId).toBe('user-WOMEN_USER');
      expect(emergencyService.createContact).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Mum', userId: 'victim-other' }),
        expect.objectContaining({ role: ROLES.WOMEN_USER }),
        expect.anything()
      );
    });

    test('role without EMERGENCY_CONTACTS_MANAGE creating a contact → 403 passed through', async () => {
      const token = authed(ROLES.LEGAL_OFFICER);
      emergencyService.createContact.mockImplementation(() =>
        forbidden('Insufficient permissions to manage emergency contacts.')
      );
      const res = await request(app)
        .post('/api/v1/emergency-contacts')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Mum', phone: '+919876543210' });
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Insufficient permissions to manage emergency contacts/);
    });

    test('invalid email on create → 400 before the service runs', async () => {
      const token = authed(ROLES.WOMEN_USER);
      const res = await request(app)
        .post('/api/v1/emergency-contacts')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Mum', phone: '+919876543210', email: 'not-an-email' });
      expect(res.status).toBe(400);
      expect(emergencyService.createContact).not.toHaveBeenCalled();
    });

    test('WOMEN_USER updating another user\u2019s contact → 403 passed through', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.updateContact.mockImplementation(() =>
        forbidden('You do not have access to this contact.')
      );
      const res = await request(app)
        .put('/api/v1/emergency-contacts/other-contact')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Hacked' });
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('You do not have access to this contact.');
      expect(emergencyService.updateContact).toHaveBeenCalledWith('other-contact', expect.anything(), expect.anything(), expect.anything());
    });
  });

  describe('Part 5: Safe journeys HTTP contract', () => {
    test('invalid expectedArrivalAt on start → 400 before the service runs', async () => {
      const token = authed(ROLES.WOMEN_USER);
      const res = await request(app)
        .post('/api/v1/safe-journeys')
        .set('Authorization', `Bearer ${token}`)
        .send({ destination: 'Home', expectedArrivalAt: 'not-a-date' });
      expect(res.status).toBe(400);
      expect(emergencyService.startJourney).not.toHaveBeenCalled();
    });

    test('out-of-range coordinates on check-in → 400 before the service runs', async () => {
      const token = authed(ROLES.WOMEN_USER);
      const res = await request(app)
        .post('/api/v1/safe-journeys/journey-1/check-in')
        .set('Authorization', `Bearer ${token}`)
        .send({ lat: 999, lng: 72.87 });
      expect(res.status).toBe(400);
      expect(emergencyService.checkInJourney).not.toHaveBeenCalled();
    });

    test('role without JOURNEY_TRACK starting a journey → 403 passed through', async () => {
      const token = authed(ROLES.LEGAL_OFFICER);
      emergencyService.startJourney.mockImplementation(() =>
        forbidden('Insufficient permissions to start a safe journey.')
      );
      const res = await request(app)
        .post('/api/v1/safe-journeys')
        .set('Authorization', `Bearer ${token}`)
        .send({ destination: 'Home' });
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Insufficient permissions to start a safe journey/);
    });

    test('unsafe report route forwards journeyId + reason to the service (privacy-safe contract)', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.reportUnsafe.mockResolvedValue({ journeyId: 'journey-1', status: 'USER_FEELS_UNSAFE', emergencyEvent: { eventId: 'evt-threat-1' } });
      const res = await request(app)
        .post('/api/v1/safe-journeys/journey-1/unsafe')
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'Someone is following me' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('USER_FEELS_UNSAFE');
      expect(res.body.data.emergencyEvent.eventId).toBe('evt-threat-1');
      expect(emergencyService.reportUnsafe).toHaveBeenCalledWith('journey-1', expect.objectContaining({ reason: 'Someone is following me' }), expect.anything(), expect.anything());
    });

    test('completing another user\u2019s journey → 403 passed through from the service', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.completeJourney.mockImplementation(() =>
        forbidden('You do not have access to this journey.')
      );
      const res = await request(app)
        .post('/api/v1/safe-journeys/journey-other/complete')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('You do not have access to this journey.');
      expect(emergencyService.completeJourney).toHaveBeenCalledWith('journey-other', expect.anything(), expect.anything(), expect.anything());
    });
  });

  describe('Part 7: expected arrival, overdue attention and the responder queue HTTP contract', () => {
    test('still-travelling forwards the position and answers 200', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.stillTravelling.mockResolvedValue({ journeyId: 'journey-1', status: 'ON_TRACK', isOverdue: false });
      const res = await request(app)
        .post('/api/v1/safe-journeys/journey-1/still-travelling')
        .set('Authorization', `Bearer ${token}`)
        .send({ lat: 19.2, lng: 73.0 });
      expect(res.status).toBe(200);
      expect(res.body.data.isOverdue).toBe(false);
      expect(emergencyService.stillTravelling).toHaveBeenCalledWith(
        'journey-1',
        expect.objectContaining({ lat: 19.2, lng: 73.0 }),
        expect.anything(),
        expect.anything()
      );
    });

    test('still-travelling with out-of-range coordinates → 400 before the service runs', async () => {
      const token = authed(ROLES.WOMEN_USER);
      const res = await request(app)
        .post('/api/v1/safe-journeys/journey-1/still-travelling')
        .set('Authorization', `Bearer ${token}`)
        .send({ lat: 999, lng: 72.87 });
      expect(res.status).toBe(400);
      expect(emergencyService.stillTravelling).not.toHaveBeenCalled();
    });

    test('the attention queue is responder-only and declares itself non-emergency', async () => {
      const token = authed(ROLES.SAFETY_RESPONDER);
      emergencyService.overdueAttention.mockResolvedValue({
        journeys: [{ journeyId: 'journey-1', attentionLevel: 'DELAYED' }],
        total: 1,
        pagination: { page: 1, limit: 25, total: 1, pages: 1 },
        classification: 'ATTENTION_ONLY',
        notAnEmergency: true,
      });
      const res = await request(app)
        .get('/api/v1/emergency/attention/overdue')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      // The classification travels with the payload so a client cannot present
      // this feed as an emergency queue by accident.
      expect(res.body.data.classification).toBe('ATTENTION_ONLY');
      expect(res.body.data.notAnEmergency).toBe(true);
      expect(emergencyService.overdueAttention).toHaveBeenCalledWith(
        expect.any(Object),
        expect.anything(),
        expect.anything()
      );
    });

    test('a woman cannot read the attention queue → 403 passed through from the service', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.overdueAttention.mockImplementation(() =>
        forbidden('Insufficient permissions to view the attention queue.')
      );
      const res = await request(app)
        .get('/api/v1/emergency/attention/overdue')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
      // Refused at the personal-safety boundary: the overdue-attention queue is
      // the responder's working view, not something a woman reads.
      expect(res.body.message).toBe('This area is not part of your personal safety service.');
      expect(res.body.errors.code).toBe('WOMEN_USER_INTERNAL_MODULE');
    });

    test('acknowledging attention needs no client-supplied identity', async () => {
      const token = authed(ROLES.SAFETY_RESPONDER);
      emergencyService.acknowledgeAttention.mockResolvedValue({ journeyId: 'journey-1', attentionAcknowledgedAt: new Date() });
      const res = await request(app)
        .post('/api/v1/emergency/attention/journey-1/acknowledge')
        .set('Authorization', `Bearer ${token}`)
        .send({ acknowledgedBy: 'usr-someone-else', priority: 'HIGH' });
      expect(res.status).toBe(200);
      // A responder identity can never be chosen by the caller.
      expect(emergencyService.acknowledgeAttention).toHaveBeenCalledWith(
        'journey-1',
        expect.anything(),
        expect.anything()
      );
    });

    test('escalating attention without a reason → 400 before the service runs', async () => {
      const token = authed(ROLES.SAFETY_RESPONDER);
      const res = await request(app)
        .post('/api/v1/emergency/attention/journey-1/escalate')
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: '   ' });
      expect(res.status).toBe(400);
      expect(emergencyService.escalateAttention).not.toHaveBeenCalled();
    });

    test('escalating attention requires the reason, and the body is the only client input', async () => {
      const token = authed(ROLES.SAFETY_RESPONDER);
      emergencyService.escalateAttention.mockResolvedValue({ journeyId: 'journey-1', attentionEscalatedAt: new Date() });
      const res = await request(app)
        .post('/api/v1/emergency/attention/journey-1/escalate')
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'No check-in 25 minutes past due', target: 'POLICE', priority: 'HIGH' });
      expect(res.status).toBe(200);
      // The route passes the body through, exactly as every other route in this
      // service does. That `target: 'POLICE'` cannot reach a police dispatch is
      // enforced one layer down, in the service — see the service suite.
      const [, body] = emergencyService.escalateAttention.mock.calls[0];
      expect(body.reason).toBe('No check-in 25 minutes past due');
    });
  });

  describe('Part 6: Safety responder experience HTTP contract', () => {
    test('POST /emergency/:id/respond is forwarded to the service and returns 200', async () => {
      const token = authed(ROLES.SAFETY_RESPONDER);
      emergencyService.respondEvent.mockResolvedValue({ eventId: 'e-1', status: 'RESPONDING' });
      const res = await request(app)
        .post('/api/v1/emergency/e-1/respond')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('RESPONDING');
      expect(emergencyService.respondEvent).toHaveBeenCalledWith('e-1', expect.objectContaining({ role: ROLES.SAFETY_RESPONDER }), expect.anything());
    });

    test('role without response permission is denied by the server (403 passthrough)', async () => {
      const token = authed(ROLES.LEGAL_OFFICER);
      emergencyService.respondEvent.mockImplementation(() =>
        forbidden('Insufficient permissions to start an emergency response.')
      );
      const res = await request(app)
        .post('/api/v1/emergency/e-1/respond')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Insufficient permissions to start an emergency response/);
    });

    test('CSV status/type query params flow through to the backend list (server-side queue filters)', async () => {
      const token = authed(ROLES.SAFETY_RESPONDER);
      emergencyService.listEvents.mockResolvedValue({ events: [], total: 0, pagination: { page: 1, limit: 50, total: 0, pages: 0 } });

      const res = await request(app)
        .get('/api/v1/emergency?status=TRIGGERED,RESPONDING&type=SOS')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(emergencyService.listEvents).toHaveBeenCalledWith(
        { status: 'TRIGGERED,RESPONDING', type: 'SOS' },
        expect.anything(),
        expect.objectContaining({ role: ROLES.SAFETY_RESPONDER }),
        expect.anything()
      );
    });

    test('SAFETY_RESPONDER opening event detail is authorized (200) while non-responder is 403', async () => {
      const token = authed(ROLES.SAFETY_RESPONDER);
      emergencyService.getEvent.mockResolvedValue({ eventId: 'e-1', type: 'SOS', status: 'TRIGGERED' });
      const ok = await request(app)
        .get('/api/v1/emergency/e-1')
        .set('Authorization', `Bearer ${token}`);
      expect(ok.status).toBe(200);
      expect(ok.body.data.eventId).toBe('e-1');

      const coldToken = authed(ROLES.READ_ONLY_OFFICER);
      emergencyService.getEvent.mockImplementation(() =>
        forbidden('Insufficient permissions to view emergency reports.')
      );
      const denied = await request(app)
        .get('/api/v1/emergency/e-1')
        .set('Authorization', `Bearer ${coldToken}`);
      expect(denied.status).toBe(403);
    });
  });

  describe('Part 9: journey completion HTTP contract', () => {
    test('completing forwards the final position and returns the arrival record', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.completeJourney.mockResolvedValue({
        journeyId: 'journey-1',
        status: 'COMPLETED',
        completedAt: '2026-03-04T19:50:00.000Z',
        actualArrivalAt: '2026-03-04T19:50:00.000Z',
        actualDurationMin: 30,
        minutesVsExpected: 10,
        arrivedLate: true,
        monitoringStopped: true,
      });
      const res = await request(app)
        .post('/api/v1/safe-journeys/journey-1/complete')
        .set('Authorization', `Bearer ${token}`)
        .send({ lat: 19.2, lng: 72.8, accuracy: 12, capturedAt: '2026-03-04T19:49:58.000Z' });
      expect(res.status).toBe(200);
      // The screen is built from these, not from a client-side guess.
      expect(res.body.data.actualDurationMin).toBe(30);
      expect(res.body.data.arrivedLate).toBe(true);
      expect(res.body.data.monitoringStopped).toBe(true);
      expect(emergencyService.completeJourney).toHaveBeenCalledWith(
        'journey-1',
        expect.objectContaining({ lat: 19.2, lng: 72.8, accuracy: 12 }),
        expect.anything(),
        expect.anything()
      );
    });

    test('completing with no body at all still works — location is optional', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.completeJourney.mockResolvedValue({ journeyId: 'journey-1', status: 'COMPLETED' });
      const res = await request(app)
        .post('/api/v1/safe-journeys/journey-1/complete')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(emergencyService.completeJourney).toHaveBeenCalledWith(
        'journey-1',
        expect.anything(),
        expect.anything(),
        expect.anything()
      );
    });

    test('out-of-range coordinates on completion → 400 before the service runs', async () => {
      const token = authed(ROLES.WOMEN_USER);
      const res = await request(app)
        .post('/api/v1/safe-journeys/journey-1/complete')
        .set('Authorization', `Bearer ${token}`)
        .send({ lat: 999, lng: 72.8 });
      expect(res.status).toBe(400);
      expect(emergencyService.completeJourney).not.toHaveBeenCalled();
    });

    test('a client-supplied arrival time, status or owner is not a validated field', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.completeJourney.mockResolvedValue({ journeyId: 'journey-1', status: 'COMPLETED' });
      const res = await request(app)
        .post('/api/v1/safe-journeys/journey-1/complete')
        .set('Authorization', `Bearer ${token}`)
        .send({ completedAt: '2020-01-01T00:00:00.000Z', status: 'COMPLETED', userId: 'usr-someone-else' });
      // Nothing extra in the body is rejected, and nothing extra is honoured:
      // the service takes its arrival from its own clock and its owner from the
      // token. That guarantee is asserted in the service suite, which is the
      // layer that can actually enforce it.
      expect(res.status).toBe(200);
    });

    test('a duplicate completion is answered with the journey, not an error', async () => {
      const token = authed(ROLES.WOMEN_USER);
      // What the service returns when a completion is retried.
      emergencyService.completeJourney.mockResolvedValue({
        journeyId: 'journey-1',
        status: 'COMPLETED',
        alreadyCompleted: true,
        completedAt: '2026-03-04T19:50:00.000Z',
      });
      const res = await request(app)
        .post('/api/v1/safe-journeys/journey-1/complete')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.alreadyCompleted).toBe(true);
    });
  });

  describe('Part 8: legacy /safety surface is schema-validated and least-privilege gated', () => {
    test('legacy /safety/sos rejects malformed location with 400 before the service runs', async () => {
      const token = authed(ROLES.WOMEN_USER);
      const res = await request(app)
        .post('/api/v1/safety/sos')
        .set('Authorization', `Bearer ${token}`)
        .send({ type: 'SOS', shareLocation: true, location: { lat: 999, lng: 12.3 } });
      expect(res.status).toBe(400);
      expect(res.body.message).toBeTruthy();
      expect(emergencyService.triggerEvent).not.toHaveBeenCalled();
    });

    test('legacy /safety/sos with a valid body reaches the service and returns 201', async () => {
      const token = authed(ROLES.WOMEN_USER);
      emergencyService.triggerEvent.mockResolvedValue({ eventId: 'legacy-1', status: 'TRIGGERED', type: 'SOS' });

      const res = await request(app)
        .post('/api/v1/safety/sos')
        .set('Authorization', `Bearer ${token}`)
        .send({ description: 'following me' });
      expect(res.status).toBe(201);
      expect(res.body.data.eventId).toBe('legacy-1');
      // Service sees a server-forced type and the authenticated identity, never a spoofed body.type/reportedBy.
      expect(emergencyService.triggerEvent).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'following me', type: 'SOS' }),
        expect.objectContaining({ role: ROLES.WOMEN_USER }),
        expect.anything()
      );
    });

    test('legacy /safety/journey validates reported coordinates and rejects out-of-range locations before the service', async () => {
      const token = authed(ROLES.WOMEN_USER);
      const res = await request(app)
        .post('/api/v1/safety/journey')
        .set('Authorization', `Bearer ${token}`)
        .send({ destination: 'Home', source: { lat: 999, lng: 72.87 } });
      expect(res.status).toBe(400);
      expect(emergencyService.startJourney).not.toHaveBeenCalled();
    });

    test('legacy /safety/respond stays role-gated: READ_ONLY_OFFICER → 403, responder → 200', async () => {
      const coldToken = authed(ROLES.READ_ONLY_OFFICER);
      const denied = await request(app)
        .post('/api/v1/safety/respond')
        .set('Authorization', `Bearer ${coldToken}`)
        .send({ eventId: 'e-1' });
      expect(denied.status).toBe(403);

      const respToken = authed(ROLES.SAFETY_RESPONDER);
      emergencyService.respondEvent.mockResolvedValue({ eventId: 'e-1', status: 'RESPONDING' });
      const ok = await request(app)
        .post('/api/v1/safety/respond')
        .set('Authorization', `Bearer ${respToken}`)
        .send({ eventId: 'e-1' });
      expect(ok.status).toBe(200);
    });
  });

  // PART 6 — the operational dashboard is reachable at its own literal path and
  // is authenticated for every role. The service decides who may read counts;
  // what the router guarantees is that an anonymous caller gets nowhere, and
  // that the literal path is not swallowed by /:eventId.
  describe('Part 6 — GET /api/v1/emergency/responder/dashboard', () => {
    test('every role is authenticated, and the service is always consulted', async () => {
      const anonymous = await request(app).get('/api/v1/emergency/responder/dashboard');
      expect(anonymous.status).toBe(401);
      expect(emergencyService.responderDashboard).not.toHaveBeenCalled();

      for (const role of [
        ROLES.SAFETY_RESPONDER,
        ROLES.SUPER_ADMIN,
        ROLES.SENIOR_OFFICER,
        ROLES.SUPER_OFFICER,
        ROLES.INVESTIGATION_OFFICER,
        ROLES.FORENSIC_OFFICER,
        ROLES.LEGAL_OFFICER,
        ROLES.COURT_USER,
        ROLES.AUDITOR,
        ROLES.READ_ONLY_OFFICER,
      ]) {
        emergencyService.responderDashboard.mockResolvedValue({
          counts: { activeSos: 0, feelUnsafe: 0, overdueJourneys: 0, activeJourneys: 0, openEscalations: 0 },
          requiresAttention: 0,
          escalationAccess: true,
          asOf: new Date(),
        });
        const res = await request(app)
          .get('/api/v1/emergency/responder/dashboard')
          .set('Authorization', `Bearer ${authed(role)}`);
        expect(res.status).toBe(200);
        expect(emergencyService.responderDashboard).toHaveBeenCalled();
      }
    });

    test('a WOMEN_USER is refused the responder dashboard and it is never computed for her', async () => {
      const res = await request(app)
        .get('/api/v1/emergency/responder/dashboard')
        .set('Authorization', `Bearer ${authed(ROLES.WOMEN_USER)}`);
      expect(res.status).toBe(403);
      expect(res.body.errors.code).toBe('WOMEN_USER_INTERNAL_MODULE');
      // She must not learn how many other women are in trouble.
      expect(emergencyService.responderDashboard).not.toHaveBeenCalled();
      expect(JSON.stringify(res.body)).not.toMatch(/requiresAttention|activeSos|overdueJourneys/);
    });

    test('the response carries the five real counts and no invented fields', async () => {
      emergencyService.responderDashboard.mockResolvedValue({
        counts: { activeSos: 2, feelUnsafe: 1, overdueJourneys: 3, activeJourneys: 41, openEscalations: 4 },
        requiresAttention: 10,
        escalationAccess: true,
        asOf: new Date('2026-01-01T10:00:00.000Z'),
      });
      const res = await request(app)
        .get('/api/v1/emergency/responder/dashboard')
        .set('Authorization', `Bearer ${authed(ROLES.SAFETY_RESPONDER)}`);

      expect(res.status).toBe(200);
      expect(res.body.data.counts).toEqual({
        activeSos: 2,
        feelUnsafe: 1,
        overdueJourneys: 3,
        activeJourneys: 41,
        openEscalations: 4,
      });
      expect(res.body.data.requiresAttention).toBe(10);
      expect(Object.keys(res.body.data).sort()).toEqual(
        ['asOf', 'counts', 'escalationAccess', 'requiresAttention'].sort()
      );
    });

    test('a service-level denial surfaces as 403, never as an empty dashboard', async () => {
      emergencyService.responderDashboard.mockRejectedValue(
        Object.assign(new Error('Safety responder access required.'), { statusCode: 403 })
      );
      const res = await request(app)
        .get('/api/v1/emergency/responder/dashboard')
        .set('Authorization', `Bearer ${authed(ROLES.LEGAL_OFFICER)}`);

      expect(res.status).toBe(403);
      expect(res.body.counts).toBeUndefined();
    });
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });
});