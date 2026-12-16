// Regression tests for the Module 8 workflow-page loading bug.
//
// Why this file exists: the Workflow page showed a generic "Failed to load
// workflows" fallback. Diagnosis showed the app itself is correct on a fresh
// stack, but the fallback fires whenever an API call does not return a JSON
// `{ message }` — most notably Express's default HTML 404 body. That happens
// whenever a route is missing on the deployed backend (stale/mismatched
// deploy). These tests pin down the contract so the page can never break in
// the same way again:
//   1. Unknown /api/v1 routes MUST return JSON (never an HTML 404 body).
//   2. The workflow list endpoints MUST produce 401/403/200 JSON responses
//      with a human-readable `message` for unauthenticated/unauthorized/
//      authorized callers respectively.

process.env.JWT_SECRET = 'ci-workflow-regression-secret';

jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
  logNoWait: jest.fn(),
  getLogs: jest.fn().mockResolvedValue({ logs: [], pagination: { total: 0 } }),
  verifyIntegrity: jest.fn().mockResolvedValue({ ok: true }),
}));

jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
}));

jest.mock('../src/services/workflow.service', () => ({
  listPending: jest.fn(),
  listInstances: jest.fn(),
  listStartable: jest.fn(),
  getInstanceByEntity: jest.fn(),
  startWorkflow: jest.fn(),
  listDefinitions: jest.fn(),
  getDefinition: jest.fn(),
  createDefinition: jest.fn(),
  updateDefinition: jest.fn(),
  deactivateDefinition: jest.fn(),
  getInstance: jest.fn(),
  actOnInstance: jest.fn(),
  getDelegations: jest.fn(),
  createDelegation: jest.fn(),
  revokeDelegation: jest.fn(),
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../src/models/User');
const workflowService = require('../src/services/workflow.service');
const { ROLES, ROLE_PERMISSIONS } = require('../src/utils/constants');

describe('Module 8 regression: Workflow page loading contract', () => {
  let app;

  beforeAll(() => {
    app = require('../src/app');
  });

  beforeEach(() => {
    jest.clearAllMocks();
    const pendingShape = {
      instances: [],
      total: 0,
      pagination: { page: 1, limit: 10, pages: 1, total: 0 },
    };
    workflowService.listPending.mockResolvedValue(pendingShape);
    workflowService.listInstances.mockResolvedValue(pendingShape);
  });

  describe('API 404 responses are always JSON (root cause of the fallback)', () => {
    test('unknown /api/v1 route returns JSON 404 with a message, never HTML', async () => {
      // Signed in, because the internal platform routers are now authenticated
      // as a whole (authenticate -> denyWomenUser -> sub-router) so the
      // personal-safety boundary can read the role off a verified token. An
      // anonymous caller to a module URL now gets 401; the JSON-never-HTML
      // contract this test exists to protect is asserted for the signed-in
      // case, which is the one the Workflow page ever hits.
      const token = jwt.sign({ id: 'user-investigator' }, process.env.JWT_SECRET, { algorithm: 'HS256' });
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({
          role: ROLES.INVESTIGATION_OFFICER,
          permissions: ROLE_PERMISSIONS[ROLES.INVESTIGATION_OFFICER] || [],
          isActive: true,
        }),
      });

      const res = await request(app)
        .get('/api/v1/workflow/bogus-route')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(404);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBeTruthy();
      expect(String(res.body.message)).toMatch(/not found/i);
    });

    test('an anonymous request to an internal module URL is JSON, never HTML', async () => {
      const res = await request(app).get('/api/v1/workflow/bogus-route');
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBeTruthy();
    });

    test('unknown top-level /api route returns JSON 404', async () => {
      const res = await request(app).get('/api/v2/does-not-exist');
      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBeTruthy();
    });
  });

  describe('Workflow list endpoints speak JSON with a message at every auth level', () => {
    test('unauthenticated request → 401 JSON with message', async () => {
      const res = await request(app).get('/api/v1/workflow/instances/pending');
      expect(res.status).toBe(401);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body.message).toBeTruthy();
    });

    test('a WOMEN_USER → 403 JSON, refused at the personal-safety boundary', async () => {
      const token = jwt.sign({ id: 'user-women' }, process.env.JWT_SECRET, { algorithm: 'HS256' });
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({
          role: ROLES.WOMEN_USER,
          permissions: ROLE_PERMISSIONS[ROLES.WOMEN_USER] || [],
          isActive: true,
        }),
      });

      expect(ROLE_PERMISSIONS[ROLES.WOMEN_USER]).not.toContain('workflow.view');

      const res = await request(app)
        .get('/api/v1/workflow/instances/pending')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body.success).toBe(false);
      // She is told this is outside her product and where to go, and the
      // workflow service is never reached at all.
      expect(res.body.message).toBe('This area is not part of your personal safety service.');
      expect(res.body.errors.code).toBe('WOMEN_USER_INTERNAL_MODULE');
      expect(workflowService.listPending).not.toHaveBeenCalled();
    });

    test('an employee role without workflow.view → 403 JSON with the permission message', async () => {
      // The employee path is unchanged: the permission layer answers, and the
      // service is consulted as before.
      const token = jwt.sign({ id: 'user-legal' }, process.env.JWT_SECRET, { algorithm: 'HS256' });
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({
          role: ROLES.LEGAL_OFFICER,
          permissions: ROLE_PERMISSIONS[ROLES.LEGAL_OFFICER] || [],
          isActive: true,
        }),
      });
      const gateError = new Error('Insufficient permissions to view workflows.');
      gateError.statusCode = 403;
      workflowService.listPending.mockRejectedValue(gateError);

      const res = await request(app)
        .get('/api/v1/workflow/instances/pending')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Insufficient permissions to view workflows.');
      expect(workflowService.listPending).toHaveBeenCalled();
    });

    test('INVESTIGATION_OFFICER → 200 JSON with instances list + pagination', async () => {
      const token = jwt.sign({ id: 'user-investigator' }, process.env.JWT_SECRET, { algorithm: 'HS256' });
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({
          role: ROLES.INVESTIGATION_OFFICER,
          permissions: ROLE_PERMISSIONS[ROLES.INVESTIGATION_OFFICER] || [],
          isActive: true,
        }),
      });

      const res = await request(app)
        .get('/api/v1/workflow/instances/pending?page=1&limit=10')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBeTruthy();
      expect(Array.isArray(res.body.data.instances)).toBe(true);
      expect(res.body.data.pagination).toBeTruthy();
      expect(workflowService.listPending).toHaveBeenCalled();
    });

    test('SUPER_ADMIN → 200 JSON contract is identical', async () => {
      const token = jwt.sign({ id: 'user-super' }, process.env.JWT_SECRET, { algorithm: 'HS256' });
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({
          role: ROLES.SUPER_ADMIN,
          permissions: [],
          isActive: true,
        }),
      });

      const res = await request(app)
        .get('/api/v1/workflow/instances')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.instances)).toBe(true);
      expect(res.body.data.pagination).toBeTruthy();
    });
  });

  describe('Startable entities endpoint (/workflow/startable)', () => {
    test('unauthenticated request → 401 JSON with message', async () => {
      const res = await request(app).get('/api/v1/workflow/startable');
      expect(res.status).toBe(401);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body.message).toBeTruthy();
    });

    test('role without workflow.create → 403 JSON with message', async () => {
      const token = jwt.sign({ id: 'user-legal' }, process.env.JWT_SECRET, { algorithm: 'HS256' });
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({
          role: ROLES.LEGAL_OFFICER,
          permissions: ROLE_PERMISSIONS[ROLES.LEGAL_OFFICER] || [],
          isActive: true,
        }),
      });
      const gateError = new Error('Insufficient permissions to start workflows.');
      gateError.statusCode = 403;
      workflowService.listStartable.mockRejectedValue(gateError);

      expect(ROLE_PERMISSIONS[ROLES.LEGAL_OFFICER]).not.toContain('workflow.create');

      const res = await request(app)
        .get('/api/v1/workflow/startable')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Insufficient permissions to start workflows.');
      expect(workflowService.listStartable).toHaveBeenCalled();
    });

    test('SENIOR_OFFICER → 200 JSON with entities + pagination', async () => {
      const token = jwt.sign({ id: 'user-senior' }, process.env.JWT_SECRET, { algorithm: 'HS256' });
      User.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({
          role: ROLES.SENIOR_OFFICER,
          permissions: ROLE_PERMISSIONS[ROLES.SENIOR_OFFICER] || [],
          isActive: true,
        }),
      });
      workflowService.listStartable.mockResolvedValue({
        entities: [
          {
            entityType: 'CASE',
            entityId: 'case-1',
            caseId: 'case-1',
            caseNumber: 'CASE-2026-000001',
            caseTitle: 'images.jpeg',
            entityTitle: 'images.jpeg',
            type: 'DRAFT',
            status: 'DRAFT',
            sensitivity: 'NORMAL',
          },
        ],
        total: 1,
        pagination: { page: 1, limit: 10, total: 1, pages: 1 },
      });

      const res = await request(app)
        .get('/api/v1/workflow/startable?entityType=CASE&page=1&limit=10')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.entities)).toBe(true);
      expect(res.body.data.entities[0].caseNumber).toBe('CASE-2026-000001');
      expect(res.body.data.pagination).toBeTruthy();
      expect(workflowService.listStartable).toHaveBeenCalled();
    });
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });
});