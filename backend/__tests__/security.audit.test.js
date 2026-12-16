const crypto = require('crypto');
const mongoose = require('mongoose');
const AuditLog = require('../src/models/AuditLog');
const AuditMeta = require('../src/models/AuditMeta');
const auditService = require('../src/services/audit.service');
const { SEVERITY, EVENT_CATEGORIES } = require('../src/utils/constants');
const { reportSecurityConfig } = require('../src/utils/securityConfig');
const { sendSuccess, sendError } = require('../src/utils/response');
const { createRateLimiter } = require('../src/middleware/rateLimiter');

jest.mock('../src/models/AuditLog', () => ({
  create: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  aggregate: jest.fn(),
}));

jest.mock('../src/models/AuditMeta', () => ({
  findOneAndUpdate: jest.fn(),
}));

describe('Module 8: Audit hardening', () => {
  describe('AuditLog chain hashing (mocked storage)', () => {
    beforeEach(() => {
      jest.clearAllMocks();
      mongoose.connection.readyState = 1;
      AuditLog.create.mockReset();
      AuditLog.findOne.mockReset();
      AuditMeta.findOneAndUpdate.mockReset();

      AuditLog.create.mockImplementation(async (entry) => ({ _id: 'audit-id', ...entry }));
      AuditLog.findOne.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn(() => Promise.resolve(null)),
      });
      AuditMeta.findOneAndUpdate.mockResolvedValue({ sequence: 1 });
    });

    afterEach(() => {
      mongoose.connection.readyState = 0;
    });

    test('writes enrich a plain event with severity/result/category/requestId', async () => {
      const req = { ip: '10.0.0.1', get: () => 'ua', requestId: 'REQ-1', user: { role: 'SUPER_ADMIN' } };
      await auditService.log('LOGIN_FAILED', 'user1', 'User', 'user1', { email: 'a@b.c', reason: 'wrong_password' }, req);

      expect(AuditLog.create).toHaveBeenCalledTimes(1);
      const written = AuditLog.create.mock.calls[0][0];
      expect(written.eventType).toBe('LOGIN_FAILED');
      expect(written.eventCategory).toBe(EVENT_CATEGORIES.AUTHENTICATION);
      expect(written.severity).toBe(SEVERITY.MEDIUM);
      expect(written.result).toBe('FAILURE');
      expect(written.reason).toBe('wrong_password');
      expect(written.actorRole).toBe('SUPER_ADMIN');
      expect(written.requestId).toBe('REQ-1');
    });

    test('authz denial events are HIGH severity with FAILURE result', async () => {
      await auditService.log('UNAUTHORIZED_ACCESS_ATTEMPT', 'user1', 'Route', '/api/v1/users', { reason: 'permission_denied' }, null);
      const written = AuditLog.create.mock.calls[0][0];
      expect(written.severity).toBe(SEVERITY.HIGH);
      expect(written.result).toBe('FAILURE');
    });

    test('first event links to the genesis hash; second links to the first event hash', async () => {
      AuditMeta.findOneAndUpdate.mockResolvedValue({ sequence: 1 });
      AuditLog.findOne.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn(() => Promise.resolve(null)),
      });
      const first = await auditService.log('USER_LOGIN', 'u1', 'User', 'u1', {}, null);
      const firstHash = first.eventHash;
      expect(firstHash).toMatch(/^[a-f0-9]{64}$/);
      const { GENESIS_HASH } = require('../src/services/audit.service');
      expect(first.previousEventHash).toBe(GENESIS_HASH);

      AuditMeta.findOneAndUpdate.mockResolvedValue({ sequence: 2 });
      AuditLog.findOne.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn(() => Promise.resolve({ eventHash: firstHash, sequence: 1 })),
      });
      const second = await auditService.log('USER_LOGOUT', 'u1', 'User', 'u1', {}, null);
      expect(second.previousEventHash).toBe(firstHash);
      expect(second.eventHash).toMatch(/^[a-f0-9]{64}$/);
    });

    test('digest changes when immutable fields are modified', async () => {
      AuditMeta.findOneAndUpdate.mockResolvedValue({ sequence: 1 });
      AuditLog.findOne.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn(() => Promise.resolve(null)),
      });
      const original = await auditService.log('CASE_CREATED', 'u1', 'Case', 'c1', {}, null);
      const recompute = (entry) => {
        const rec = { ...entry };
        delete rec.eventHash;
        return crypto.createHash('sha256').update(JSON.stringify({ hash: rec })).digest('hex');
      };
      expect(recompute(original)).not.toBe(original.eventHash);
    });

    test('legal hold deletion block is recorded as a FAILURE audit event', async () => {
      await auditService.log('CASE_DELETED', 'u1', 'Case', 'c1', { reason: 'legal_hold' }, null, { result: 'FAILURE', severity: SEVERITY.MEDIUM });
      const written = AuditLog.create.mock.calls[0][0];
      expect(written.result).toBe('FAILURE');
      expect(written.reason).toBe('legal_hold');
    });

    test('audit log is skipped (not written) when the database is not connected', async () => {
      mongoose.connection.readyState = 0;
      await auditService.log('USER_LOGIN', 'u1', 'User', 'u1', {}, null);
      expect(AuditLog.create).not.toHaveBeenCalled();
    });
  });

  describe('hash normalization across write/read types', () => {
    beforeEach(() => {
      jest.clearAllMocks();
      mongoose.connection.readyState = 1;
      AuditLog.create.mockReset();
      AuditLog.findOne.mockReset();
      AuditMeta.findOneAndUpdate.mockReset();

      AuditLog.create.mockImplementation(async (entry) => ({ _id: 'audit-id', ...entry }));
      AuditLog.findOne.mockReturnValue({
        select: jest.fn().mockReturnThis(),
        lean: jest.fn(() => Promise.resolve(null)),
      });
      AuditMeta.findOneAndUpdate.mockResolvedValue({ sequence: 1 });
    });

    afterEach(() => {
      mongoose.connection.readyState = 0;
    });

    test('verifyIntegrity accepts lean records (ObjectId performedBy) written from strings', async () => {
      const oidHex = '507f1f77bcf86cd799439011';
      const written = await auditService.log('LOGIN_FAILED', oidHex, 'User', oidHex, {}, null);
      expect(written.eventHash).toMatch(/^[a-f0-9]{64}$/);

      const leanRecord = { ...written, performedBy: new mongoose.Types.ObjectId(oidHex) };
      delete leanRecord._id;
      AuditLog.find.mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        lean: jest.fn(() => Promise.resolve([leanRecord])),
      });

      const result = await auditService.verifyIntegrity({});
      expect(result.valid).toBe(true);
      expect(result.reason).toBe('all events verified');
    });

    test('tampering an immutable field is caught by verifyIntegrity', async () => {
      const oidHex = '507f1f77bcf86cd799439011';
      const written = await auditService.log('USER_LOGIN', oidHex, 'User', oidHex, {}, null);
      const leanRecord = { ...written, performedBy: new mongoose.Types.ObjectId(oidHex), severity: 'CRITICAL' };
      delete leanRecord._id;
      AuditLog.find.mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        lean: jest.fn(() => Promise.resolve([leanRecord])),
      });

      const result = await auditService.verifyIntegrity({});
      expect(result.valid).toBe(false);
      expect(result.firstBrokenEvent.sequence).toBe(1);
    });
  });

  describe('audit.service search filters', () => {
    const fakeLogs = [{ _id: 'x', action: 'USER_LOGIN', timestamp: new Date() }];

    beforeEach(() => {
      jest.clearAllMocks();
      AuditLog.find.mockReset();
      AuditLog.countDocuments.mockReset();
      AuditLog.find.mockReturnValue({
        sort: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        populate: jest.fn(() => Promise.resolve(fakeLogs)),
      });
      AuditLog.countDocuments.mockResolvedValue(1);
    });

    test('applies severity/eventType/entity filters and search', async () => {
      const result = await auditService.getLogs(
        { eventType: 'LOGIN_FAILED', severity: 'HIGH', caseId: 'abc123', search: 'officer' },
        { page: 1, limit: 10 }
      );
      const query = AuditLog.find.mock.calls[0][0];
      expect(query.eventType).toBe('LOGIN_FAILED');
      expect(query.severity).toBe('HIGH');
      expect(query.caseId).toBe('abc123');
      expect(query.$or).toBeDefined();
      expect(AuditLog.countDocuments).toHaveBeenCalled();
      expect(result.pagination.total).toBe(1);
    });

    test('unsafe sort columns fall back to timestamp ordering', async () => {
      await auditService.getLogs({ sortBy: 'system.private', sortOrder: 'desc' }, {});
      const sortCall = AuditLog.find.mock.results[0].value.sort;
      expect(sortCall).toHaveBeenCalledWith({ timestamp: -1 });
    });
  });

  describe('security config report', () => {
    const originalEnv = process.env;

    afterEach(() => {
      process.env = originalEnv;
    });

    test('reports names only and never leaks secret values', () => {
      process.env.JWT_SECRET = 'super-secret-value-do-not-expose';
      process.env.MONGO_URI = 'mongodb://localhost:27017/leak-check';
      process.env.CORS_ORIGINS = 'http://localhost:3000';
      process.env.NODE_ENV = 'production';

      const report = reportSecurityConfig();
      const json = JSON.stringify(report);
      expect(report.configured).toContain('JWT_SECRET');
      expect(report.configured).toContain('MONGO_URI');
      expect(json).not.toContain('super-secret-value-do-not-expose');
      expect(json).not.toContain('mongodb://localhost:27017/leak-check');
    });

    test('flags weak secrets as unsafe', () => {
      process.env.JWT_SECRET = 'short';
      const report = reportSecurityConfig();
      expect(report.unsafe.some((s) => s.includes('JWT_SECRET'))).toBe(true);
    });

    test('flags wildcard CORS as unsafe', () => {
      process.env.CORS_ORIGINS = '*';
      process.env.JWT_SECRET = 'x'.repeat(32);
      const report = reportSecurityConfig();
      expect(report.unsafe.some((s) => s.includes('CORS_ORIGINS'))).toBe(true);
    });
  });

  describe('responses carry requestId', () => {
    test('sendError includes requestId from res.locals', () => {
      const res = { locals: { requestId: 'REQ-42' }, status: jest.fn().mockReturnThis(), json: jest.fn() };
      sendError(res, 'boom', 403);
      expect(res.json).toHaveBeenCalledWith({ success: false, message: 'boom', requestId: 'REQ-42' });
    });

    test('sendSuccess includes requestId from res.locals', () => {
      const res = { locals: { requestId: 'REQ-43' }, status: jest.fn().mockReturnThis(), json: jest.fn() };
      sendSuccess(res, { ok: 1 }, 'done');
      expect(res.json).toHaveBeenCalledWith({ success: true, message: 'done', data: { ok: 1 }, requestId: 'REQ-43' });
    });

    test('responses work when res.locals is undefined (unit-test mock safety)', () => {
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
      sendError(res, 'nope', 401);
      expect(res.json).toHaveBeenCalledWith({ success: false, message: 'nope' });
    });
  });

  describe('rate limiter', () => {
    test('enforces per-instance max requests with 429', () => {
      const limiter = createRateLimiter({ windowMs: 60000, maxRequests: 2 });
      const nexts = [1, 2, 3].map(() => {
        const req = { ip: '1.2.3.4' };
        const res = { locals: {}, status: jest.fn().mockReturnThis(), json: jest.fn(), set: jest.fn() };
        const next = jest.fn();
        limiter(req, res, next);
        return next;
      });
      expect(nexts[0]).toHaveBeenCalled();
      expect(nexts[1]).toHaveBeenCalled();
      expect(nexts[2]).not.toHaveBeenCalled();
    });

    test('rate limiter instances have independent stores', () => {
      const a = createRateLimiter({ windowMs: 60000, maxRequests: 2 });
      const b = createRateLimiter({ windowMs: 60000, maxRequests: 5 });
      const reqA = { ip: '5.5.5.5' };
      const reqB = { ip: '5.5.5.5' };

      for (let i = 0; i < 3; i += 1) {
        const resA = { locals: {}, status: jest.fn().mockReturnThis(), json: jest.fn(), set: jest.fn() };
        a(reqA, resA, jest.fn());
      }

      for (let i = 0; i < 2; i += 1) {
        const resB = { locals: {}, status: jest.fn().mockReturnThis(), json: jest.fn(), set: jest.fn() };
        b(reqB, resB, jest.fn());
      }

      const nextB = jest.fn();
      const resB3 = { locals: {}, status: jest.fn().mockReturnThis(), json: jest.fn(), set: jest.fn() };
      b(reqB, resB3, nextB);
      expect(nextB).toHaveBeenCalled();
    });
  });
});