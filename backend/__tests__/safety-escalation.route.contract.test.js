// HTTP contract tests for Part 7 (Controlled Safety Escalation).
//
// The service-level rules — who may create an escalation, and for which source
// event — are proven in women-registration-and-escalations.test.js. What is
// proven HERE is the layer above it: that the router cannot be talked out of
// those rules. A route that forgot `requireRole`, or a body that let a client
// name its own escalator, would leave every service-level guarantee intact and
// still be exploitable, so the role gates and the body-ignoring behaviour are
// asserted over real HTTP with the service mocked out.

process.env.JWT_SECRET = 'ci-safety-escalation-route-secret';

jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
  logNoWait: jest.fn(),
  getLogs: jest.fn().mockResolvedValue({ logs: [], pagination: { total: 0 } }),
  verifyIntegrity: jest.fn().mockResolvedValue({ ok: true }),
}));

jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
}));

jest.mock('../src/services/safetyEscalation.service', () => ({
  create: jest.fn(),
  list: jest.fn(),
  getOne: jest.fn(),
  resolve: jest.fn(),
  cancel: jest.fn(),
  createCaseFromEscalation: jest.fn(),
  requestLegalReviewForEscalation: jest.fn(),
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const User = require('../src/models/User');
const escalationService = require('../src/services/safetyEscalation.service');
const { ROLES, ROLE_PERMISSIONS } = require('../src/utils/constants');

const ALL_ROLES = [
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

// The auth middleware loads the real user record and the role's real
// permission list, so the permission gates under test are the genuine ones
// rather than anything the token claims.
const authed = (role) => {
  User.findById.mockReturnValue({
    select: jest.fn().mockResolvedValue({
      role,
      permissions: ROLE_PERMISSIONS[role] || [],
      isActive: true,
    }),
  });
  return jwt.sign({ id: `usr-${role}`, role, email: `${String(role).toLowerCase()}@detectra.com` }, process.env.JWT_SECRET, {
    expiresIn: '15m',
  });
};

const RECORDED = {
  escalationId: 'esc-0001',
  sourceEventId: 'event-0001',
  target: 'POLICE',
  status: 'ESCALATION_RECORDED',
  reason: 'Confirmed pattern of following by the same vehicle.',
  urgency: 'HIGH',
  summary: 'Follow-up needed.',
  externalNotification: {
    sent: false,
    channel: null,
    statement: 'Recorded inside Detectra for follow-up. No police, court or legal system has been contacted, and no notification has been sent.',
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  User.findById.mockReset();
});

describe('Part 7 — POST /api/v1/safety-escalations', () => {
  const body = { sourceEventId: 'event-0001', target: 'POLICE', reason: 'Confirmed pattern of following by the same vehicle.' };

  test('an anonymous caller gets 401 and the service is never reached', async () => {
    const res = await request(app).post('/api/v1/safety-escalations').send(body);
    expect(res.status).toBe(401);
    expect(escalationService.create).not.toHaveBeenCalled();
  });

  test('only SAFETY_RESPONDER and SUPER_ADMIN reach the service, across every role in the system', async () => {
    for (const role of ALL_ROLES) {
      jest.clearAllMocks();
      if (role === ROLES.SAFETY_RESPONDER || role === ROLES.SUPER_ADMIN) {
        escalationService.create.mockResolvedValue(RECORDED);
        const ok = await request(app)
          .post('/api/v1/safety-escalations')
          .set('Authorization', `Bearer ${authed(role)}`)
          .send(body);
        expect(ok.status).toBe(201);
        expect(escalationService.create).toHaveBeenCalledTimes(1);
      } else {
        const denied = await request(app)
          .post('/api/v1/safety-escalations')
          .set('Authorization', `Bearer ${authed(role)}`)
          .send(body);
        expect(denied.status).toBe(403);
        expect(escalationService.create).not.toHaveBeenCalled();
      }
    }
  });

  test('a woman cannot post a police escalation, with a role written into the body', async () => {
    const woman = authed(ROLES.WOMEN_USER);
    const res = await request(app)
      .post('/api/v1/safety-escalations')
      .set('Authorization', `Bearer ${woman}`)
      // Everything a determined client might try to assert about itself. None of
      // it is a validated field, and none of it is consulted.
      .send({ ...body, role: ROLES.SAFETY_RESPONDER, escalatedBy: 'usr-SAFETY_RESPONDER', status: 'POLICE_NOTIFIED', sentTo: 'police' });

    expect(res.status).toBe(403);
    expect(escalationService.create).not.toHaveBeenCalled();
  });

  test('a missing escalation reason is a 400 and creates nothing', async () => {
    const res = await request(app)
      .post('/api/v1/safety-escalations')
      .set('Authorization', `Bearer ${authed(ROLES.SAFETY_RESPONDER)}`)
      .send({ sourceEventId: 'event-0001', target: 'POLICE', reason: 'why?' });
    expect(res.status).toBe(400);
    expect(escalationService.create).not.toHaveBeenCalled();
  });

  test('an unknown target is a 400, and POLICE_NOTIFIED is not a target', async () => {
    for (const target of ['NOTIFIED', 'POLICE_NOTIFIED', 'DISPATCH', 'SUPER_ADMIN']) {
      const res = await request(app)
        .post('/api/v1/safety-escalations')
        .set('Authorization', `Bearer ${authed(ROLES.SAFETY_RESPONDER)}`)
        .send({ ...body, target });
      expect(res.status).toBe(400);
    }
    expect(escalationService.create).not.toHaveBeenCalled();
  });

  test('the success message never claims a notification', async () => {
    escalationService.create.mockResolvedValue(RECORDED);
    const res = await request(app)
      .post('/api/v1/safety-escalations')
      .set('Authorization', `Bearer ${authed(ROLES.SAFETY_RESPONDER)}`)
      .send(body);

    expect(res.status).toBe(201);
    expect(res.body.message).toMatch(/recorded for follow-up/i);
    expect(res.body.message).toMatch(/no police, court or legal system has been contacted/i);
    expect(res.body.message).not.toMatch(/notified|dispatched|alerted the police|sent to/i);
    expect(res.body.data.status).toBe('ESCALATION_RECORDED');
    expect(res.body.data.externalNotification.sent).toBe(false);
  });
});

describe('Part 7 — POST /:escalationId/create-case', () => {
  const params = { escalationId: 'esc-0001' };

  test('is authenticated', async () => {
    const res = await request(app).post('/api/v1/safety-escalations/esc-0001/create-case').send({});
    expect(res.status).toBe(401);
    expect(escalationService.createCaseFromEscalation).not.toHaveBeenCalled();
  });

  test('a legal-only reader cannot reach it, and a woman never can', async () => {
    for (const role of [ROLES.LEGAL_OFFICER, ROLES.WOMEN_USER, ROLES.COURT_USER, ROLES.AUDITOR, ROLES.READ_ONLY_OFFICER, ROLES.FORENSIC_OFFICER]) {
      const res = await request(app)
        .post('/api/v1/safety-escalations/esc-0001/create-case')
        .set('Authorization', `Bearer ${authed(role)}`)
        .send({});
      expect(res.status).toBe(403);
    }
    expect(escalationService.createCaseFromEscalation).not.toHaveBeenCalled();
  });

  test('a responder passes the router gate and is still refused by the permission', async () => {
    // The important shape: the router lets the request through because the role
    // is on the route, and the SERVICE refuses because CASES_CREATE is not
    // granted to SAFETY_RESPONDER. Both halves are needed; neither alone is
    // enough, which is exactly why this test exists.
    escalationService.createCaseFromEscalation.mockRejectedValue(
      Object.assign(new Error('Your role cannot open an investigation case.'), { statusCode: 403 })
    );
    const res = await request(app)
      .post('/api/v1/safety-escalations/esc-0001/create-case')
      .set('Authorization', `Bearer ${authed(ROLES.SAFETY_RESPONDER)}`)
      .send({});

    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/cannot open an investigation case/i);
    expect(escalationService.createCaseFromEscalation).toHaveBeenCalledTimes(1);
  });

  test('a success says the safety record was referenced, not copied', async () => {
    escalationService.createCaseFromEscalation.mockResolvedValue({
      case: { caseNumber: 'CASE-2026-0042' },
      createdFromEscalation: true,
      safetyRecordCopied: false,
    });
    const res = await request(app)
      .post('/api/v1/safety-escalations/esc-0001/create-case')
      .set('Authorization', `Bearer ${authed(ROLES.SUPER_ADMIN)}`)
      .send({ title: 'Following and harassment pattern', priority: 'HIGH' });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/referenced, not copied/i);
    expect(res.body.data.safetyRecordCopied).toBe(false);
    expect(res.body.data.case.caseNumber).toBe('CASE-2026-0042');
  });

  test('the body cannot carry a woman\'s identity or position into the case', async () => {
    escalationService.createCaseFromEscalation.mockResolvedValue({ case: { caseNumber: 'CASE-2026-0042' }, safetyRecordCopied: false });
    const res = await request(app)
      .post('/api/v1/safety-escalations/esc-0001/create-case')
      .set('Authorization', `Bearer ${authed(ROLES.SUPER_ADMIN)}`)
      .send({
        title: 'Following pattern',
        womanName: 'Priya Test',
        womanPhone: '+919800000000',
        womanEmail: 'priya@example.com',
        lat: 28.6139,
        lng: 77.209,
        tags: ['emergency:event-0001', 'attacker:known'],
      });

    expect(res.status).toBe(200);
    const forwarded = escalationService.createCaseFromEscalation.mock.calls[0][1];
    // The service reads only the four fields it needs. Nothing the client sent
    // about the woman has a parameter to arrive in.
    expect(Object.keys(forwarded).sort()).toEqual(['description', 'priority', 'title', 'type'].sort());
  });

  test('an invalid case type is a 400', async () => {
    const res = await request(app)
      .post('/api/v1/safety-escalations/esc-0001/create-case')
      .set('Authorization', `Bearer ${authed(ROLES.SUPER_ADMIN)}`)
      .send({ type: 'NOT_A_CASE_TYPE' });
    expect(res.status).toBe(400);
    expect(escalationService.createCaseFromEscalation).not.toHaveBeenCalled();
  });
});

describe('Part 7 — POST /:escalationId/request-legal-review', () => {
  test('is authenticated, and a role with no business here is refused', async () => {
    const anon = await request(app).post('/api/v1/safety-escalations/esc-0001/request-legal-review').send({});
    expect(anon.status).toBe(401);

    for (const role of [ROLES.WOMEN_USER, ROLES.COURT_USER, ROLES.AUDITOR, ROLES.READ_ONLY_OFFICER, ROLES.FORENSIC_OFFICER]) {
      const res = await request(app)
        .post('/api/v1/safety-escalations/esc-0001/request-legal-review')
        .set('Authorization', `Bearer ${authed(role)}`)
        .send({ reason: 'A legal view is needed on the linked case.' });
      expect(res.status).toBe(403);
    }
    expect(escalationService.requestLegalReviewForEscalation).not.toHaveBeenCalled();
  });

  test('a success reports a request, never a conclusion', async () => {
    escalationService.requestLegalReviewForEscalation.mockResolvedValue({
      legalReviewRequested: true,
      legalConclusionRecorded: false,
    });
    const res = await request(app)
      .post('/api/v1/safety-escalations/esc-0001/request-legal-review')
      .set('Authorization', `Bearer ${authed(ROLES.LEGAL_OFFICER)}`)
      .send({ reason: 'Stalking pattern needs a legal view.' });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/no legal conclusion has been recorded/i);
    expect(res.body.message).toMatch(/Legal Officer makes the assessment/i);
    expect(res.body.data.legalConclusionRecorded).toBe(false);
  });

  test('"no case linked" is a 400 that explains itself, not a silent no-op', async () => {
    escalationService.requestLegalReviewForEscalation.mockRejectedValue(
      Object.assign(new Error('Legal assessment happens on a case. This escalation has no case linked yet, so there is nothing for the Legal Officer to assess.'), {
        statusCode: 400,
      })
    );
    const res = await request(app)
      .post('/api/v1/safety-escalations/esc-0001/request-legal-review')
      .set('Authorization', `Bearer ${authed(ROLES.LEGAL_OFFICER)}`)
      .send({ reason: 'A legal view is needed on the linked case.' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Legal assessment happens on a case/i);
  });
});

describe('Part 7 — reading an escalation', () => {
  test('a legal officer may read, and the payload carries the delivery statement and capabilities', async () => {
    escalationService.getOne.mockResolvedValue({
      ...RECORDED,
      target: 'LEGAL_OFFICER',
      capabilities: { canOpenCase: false, caseCreationUnavailableReason: 'Your role cannot open an investigation case.', canRequestLegalReview: true },
    });
    const res = await request(app)
      .get('/api/v1/safety-escalations/esc-0001')
      .set('Authorization', `Bearer ${authed(ROLES.LEGAL_OFFICER)}`);

    expect(res.status).toBe(200);
    expect(res.body.data.externalNotification.sent).toBe(false);
    expect(res.body.data.capabilities.canRequestLegalReview).toBe(true);
  });

  test('the list is unreachable to every role outside the escalation audience', async () => {
    for (const role of [ROLES.COURT_USER, ROLES.AUDITOR, ROLES.READ_ONLY_OFFICER, ROLES.FORENSIC_OFFICER, ROLES.WOMEN_USER, ROLES.INVESTIGATION_OFFICER]) {
      const res = await request(app)
        .get('/api/v1/safety-escalations')
        .set('Authorization', `Bearer ${authed(role)}`);
      expect(res.status).toBe(403);
    }
    expect(escalationService.list).not.toHaveBeenCalled();
  });
});
