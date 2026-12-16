const jwt = require('jsonwebtoken');
const { ROLES } = require('../src/utils/constants');

const JWT_SECRET = 'test-secret-key-for-testing';

function generateToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
}

function createMockReq(user = null, token = null) {
  return {
    user,
    headers: {
      authorization: token ? `Bearer ${token}` : undefined,
    },
    ip: '127.0.0.1',
    get: (name) => name === 'User-Agent' ? 'test-agent' : undefined,
    params: {},
    body: {},
  };
}

function createMockRes() {
  const res = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
  };
  return res;
}

describe('Authentication Middleware', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env.JWT_SECRET = JWT_SECRET;
    jest.resetModules();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('authenticateToken', () => {
    const { authenticateToken } = require('../src/middleware/auth');

    test('should reject request without token', () => {
      const req = createMockReq();
      const res = createMockRes();
      const next = jest.fn();

      authenticateToken(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });

    test('should reject invalid token', () => {
      const req = createMockReq(null, 'invalid-token');
      const res = createMockRes();
      const next = jest.fn();

      authenticateToken(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });

    test('should reject expired token', () => {
      const token = jwt.sign({ id: '123', role: 'INVESTIGATION_OFFICER' }, JWT_SECRET, { expiresIn: '-1s' });
      const req = createMockReq(null, token);
      const res = createMockRes();
      const next = jest.fn();

      authenticateToken(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });

    test('should accept valid token and set req.user', () => {
      const payload = { id: 'user123', email: 'test@test.com', role: 'INVESTIGATION_OFFICER' };
      const token = generateToken(payload);
      const req = createMockReq(null, token);
      const res = createMockRes();
      const next = jest.fn();

      authenticateToken(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(req.user).toBeDefined();
      expect(req.user.id).toBe('user123');
      expect(req.user.role).toBe('INVESTIGATION_OFFICER');
    });

    test('should accept valid token for each role', () => {
      Object.values(ROLES).forEach((role) => {
        const payload = { id: 'user123', email: 'test@test.com', role };
        const token = generateToken(payload);
        const req = createMockReq(null, token);
        const res = createMockRes();
        const next = jest.fn();

        authenticateToken(req, res, next);

        expect(next).toHaveBeenCalled();
        expect(req.user.role).toBe(role);
        next.mockClear();
      });
    });
  });
});

describe('RBAC Middleware', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env.JWT_SECRET = JWT_SECRET;
    jest.resetModules();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('requireRole', () => {
    const { requireRole } = require('../src/middleware/rbac');

    test('should reject unauthenticated user', () => {
      const middleware = requireRole('SUPER_ADMIN');
      const req = createMockReq();
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });

    test('should reject user with wrong role', () => {
      const middleware = requireRole('SUPER_ADMIN');
      const req = createMockReq({ id: '123', role: 'INVESTIGATION_OFFICER' });
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    });

    test('should accept user with correct role', () => {
      const middleware = requireRole('SUPER_ADMIN');
      const req = createMockReq({ id: '123', role: 'SUPER_ADMIN' });
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    test('should accept user with one of multiple allowed roles', () => {
      const middleware = requireRole('SUPER_ADMIN', 'SENIOR_OFFICER');
      const req = createMockReq({ id: '123', role: 'SENIOR_OFFICER' });
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    test('should reject user not in multiple allowed roles', () => {
      const middleware = requireRole('SUPER_ADMIN', 'SENIOR_OFFICER');
      const req = createMockReq({ id: '123', role: 'INVESTIGATION_OFFICER' });
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
    });
  });

  describe('requirePermission', () => {
    const { requirePermission } = require('../src/middleware/rbac');

    test('should reject unauthenticated user', () => {
      const middleware = requirePermission('cases.view');
      const req = createMockReq();
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
    });

    test('should grant permission to SUPER_ADMIN for any permission', () => {
      const middleware = requirePermission('users.delete', 'admin.manage');
      const req = createMockReq({ id: '123', role: 'SUPER_ADMIN' });
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    test('should grant matching permission', () => {
      const middleware = requirePermission('cases.view');
      const req = createMockReq({ id: '123', role: 'INVESTIGATION_OFFICER' });
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    test('should deny missing permission', () => {
      const middleware = requirePermission('documents.approve');
      const req = createMockReq({ id: '123', role: 'INVESTIGATION_OFFICER' });
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
    });

    test('should grant when user has all required permissions', () => {
      const middleware = requirePermission('cases.view', 'cases.create');
      const req = createMockReq({ id: '123', role: 'INVESTIGATION_OFFICER' });
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    test('should deny when user has only some required permissions', () => {
      const middleware = requirePermission('cases.view', 'users.delete');
      const req = createMockReq({ id: '123', role: 'INVESTIGATION_OFFICER' });
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
    });

    test('AUDIT_ROLES should have audit.view but not workflow.forward', () => {
      const auditMiddleware = requirePermission('audit.view');
      const req = createMockReq({ id: '123', role: 'AUDITOR' });
      const res = createMockRes();
      const next = jest.fn();

      auditMiddleware(req, res, next);
      expect(next).toHaveBeenCalled();

      const workflowMiddleware = requirePermission('workflow.forward');
      const req2 = createMockReq({ id: '123', role: 'AUDITOR' });
      const res2 = createMockRes();
      const next2 = jest.fn();

      workflowMiddleware(req2, res2, next2);
      expect(res2.status).toHaveBeenCalledWith(403);
    });
  });

  describe('requireMinRole', () => {
    const { requireMinRole } = require('../src/middleware/rbac');

    test('should reject unauthenticated user', () => {
      const middleware = requireMinRole('SENIOR_OFFICER');
      const req = createMockReq();
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
    });

    test('should accept user with higher role', () => {
      const middleware = requireMinRole('SENIOR_OFFICER');
      const req = createMockReq({ id: '123', role: 'SUPER_ADMIN' });
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    test('should accept user with exact role', () => {
      const middleware = requireMinRole('SENIOR_OFFICER');
      const req = createMockReq({ id: '123', role: 'SENIOR_OFFICER' });
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    test('should reject user with lower role', () => {
      const middleware = requireMinRole('SENIOR_OFFICER');
      const req = createMockReq({ id: '123', role: 'INVESTIGATION_OFFICER' });
      const res = createMockRes();
      const next = jest.fn();

      middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
    });
  });

  describe('preventSelfModification', () => {
    const { preventSelfModification } = require('../src/middleware/rbac');

    test('should reject unauthenticated user', () => {
      const req = createMockReq();
      req.params = { id: 'some-id' };
      const res = createMockRes();
      const next = jest.fn();

      preventSelfModification(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
    });

    test('should block role change on self', () => {
      const req = createMockReq({ id: 'user123', role: 'INVESTIGATION_OFFICER' });
      req.params = { id: 'user123' };
      req.body = { role: 'SUPER_ADMIN' };
      const res = createMockRes();
      const next = jest.fn();

      preventSelfModification(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    });

    test('should block permissions change on self', () => {
      const req = createMockReq({ id: 'user123', role: 'INVESTIGATION_OFFICER' });
      req.params = { id: 'user123' };
      req.body = { permissions: ['admin.manage'] };
      const res = createMockRes();
      const next = jest.fn();

      preventSelfModification(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
    });

    test('should allow name update on self', () => {
      const req = createMockReq({ id: 'user123', role: 'INVESTIGATION_OFFICER' });
      req.params = { id: 'user123' };
      req.body = { name: 'New Name' };
      const res = createMockRes();
      const next = jest.fn();

      preventSelfModification(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    test('should allow modification of other users', () => {
      const req = createMockReq({ id: 'user123', role: 'SUPER_ADMIN' });
      req.params = { id: 'other-user' };
      req.body = { role: 'SENIOR_OFFICER' };
      const res = createMockRes();
      const next = jest.fn();

      preventSelfModification(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    test('should block isActive change on self', () => {
      const req = createMockReq({ id: 'user123', role: 'INVESTIGATION_OFFICER' });
      req.params = { id: 'user123' };
      req.body = { isActive: false };
      const res = createMockRes();
      const next = jest.fn();

      preventSelfModification(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
    });
  });
});

describe('Auth Service', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env.JWT_SECRET = JWT_SECRET;
    process.env.JWT_EXPIRE = '24h';
    jest.resetModules();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('Token Generation', () => {
    test('should generate valid JWT token', () => {
      const token = generateToken({ id: '123', role: 'INVESTIGATION_OFFICER' });
      const decoded = jwt.verify(token, JWT_SECRET);
      expect(decoded.id).toBe('123');
      expect(decoded.role).toBe('INVESTIGATION_OFFICER');
    });

    test('should reject token with wrong secret', () => {
      const token = jwt.sign({ id: '123' }, 'wrong-secret');
      expect(() => jwt.verify(token, JWT_SECRET)).toThrow();
    });
  });

  describe('Role-Based Permission Check Logic', () => {
    const { ROLE_PERMISSIONS } = require('../src/utils/constants');

    test('Investigation Officer cannot access admin panel', () => {
      const perms = ROLE_PERMISSIONS['INVESTIGATION_OFFICER'];
      expect(perms).not.toContain('admin.manage');
      expect(perms).not.toContain('users.view');
      expect(perms).not.toContain('users.delete');
    });

    test('Senior Officer can approve documents', () => {
      const perms = ROLE_PERMISSIONS['SENIOR_OFFICER'];
      expect(perms).toContain('documents.approve');
      expect(perms).toContain('documents.reject');
    });

    test('Forensic Officer can verify documents', () => {
      const perms = ROLE_PERMISSIONS['FORENSIC_OFFICER'];
      expect(perms).toContain('documents.verify');
    });

    test('Legal Officer can approve legal documents', () => {
      const perms = ROLE_PERMISSIONS['LEGAL_OFFICER'];
      expect(perms).toContain('documents.approve');
      expect(perms).toContain('documents.reject');
    });

    test('Safety Responder can respond to emergencies', () => {
      const perms = ROLE_PERMISSIONS['SAFETY_RESPONDER'];
      expect(perms).toContain('safety.view');
      expect(perms).toContain('safety.respond');
    });

    test('Court User has read-only access', () => {
      const perms = ROLE_PERMISSIONS['COURT_USER'];
      expect(perms).toContain('documents.view');
      expect(perms).toContain('documents.download');
      expect(perms).not.toContain('documents.upload');
      expect(perms).not.toContain('documents.approve');
    });

    test('privilege escalation is prevented: lower roles cannot have admin permissions', () => {
      const lowerRoles = ['INVESTIGATION_OFFICER', 'WOMEN_USER', 'READ_ONLY_OFFICER', 'AUDITOR', 'COURT_USER'];
      lowerRoles.forEach((role) => {
        const perms = ROLE_PERMISSIONS[role];
        expect(perms).not.toContain('admin.manage');
        expect(perms).not.toContain('users.delete');
      });
    });
  });
});
