const { ROLES, ROLE_PERMISSIONS, PERMISSIONS } = require('../src/utils/constants');

jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
  findByIdAndUpdate: jest.fn(),
  create: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  aggregate: jest.fn(),
}));

jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
  getLogs: jest.fn().mockResolvedValue({ logs: [], pagination: { total: 0 } }),
}));

const User = require('../src/models/User');
const auditService = require('../src/services/audit.service');
const userService = require('../src/services/user.service');

function mockUser(overrides = {}) {
  const base = {
    _id: overrides._id || 'user-1',
    name: 'Test User',
    email: 'test@capstone.com',
    role: ROLES.INVESTIGATION_OFFICER,
    permissions: [],
    refreshTokens: [],
    isActive: true,
    department: null,
    badgeNumber: null,
    phone: null,
    save: jest.fn().mockResolvedValue(true),
    toSafeObject() {
      const { password, refreshTokens, mfaSecret, ...safe } = this;
      return safe;
    },
  };
  return { ...base, ...overrides };
}

const adminUser = () => ({
  id: 'super-admin-1',
  role: ROLES.SUPER_ADMIN,
  email: 'admin@capstone.com',
});
const officerUser = () => ({
  id: 'officer-1',
  role: ROLES.INVESTIGATION_OFFICER,
  email: 'officer@capstone.com',
});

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

function createMockRes() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Module 3: User & Role Management — Permission Matrix', () => {
  test('SUPER_ADMIN can perform all user-management operations', () => {
    const perms = ROLE_PERMISSIONS[ROLES.SUPER_ADMIN];
    [
      PERMISSIONS.USERS_VIEW,
      PERMISSIONS.USERS_CREATE,
      PERMISSIONS.USERS_UPDATE,
      PERMISSIONS.USERS_DELETE,
      PERMISSIONS.USERS_MANAGE_ROLES,
      PERMISSIONS.ADMIN_MANAGE,
    ].forEach((p) => {
      expect(perms).toContain(p);
    });
  });

  test('normal officer cannot access user-management APIs', () => {
    const officerPerms = ROLE_PERMISSIONS[ROLES.INVESTIGATION_OFFICER];
    [
      PERMISSIONS.USERS_VIEW,
      PERMISSIONS.USERS_CREATE,
      PERMISSIONS.USERS_DELETE,
      PERMISSIONS.USERS_MANAGE_ROLES,
      PERMISSIONS.ADMIN_MANAGE,
    ].forEach((p) => {
      expect(officerPerms).not.toContain(p);
    });
  });

  test('no non-admin role can manage roles', () => {
    const nonAdminRoles = [
      ROLES.INVESTIGATION_OFFICER,
      ROLES.SENIOR_OFFICER,
      ROLES.SUPER_OFFICER,
      ROLES.FORENSIC_OFFICER,
      ROLES.LEGAL_OFFICER,
      ROLES.COURT_USER,
      ROLES.AUDITOR,
      ROLES.SAFETY_RESPONDER,
      ROLES.WOMEN_USER,
      ROLES.READ_ONLY_OFFICER,
    ];
    nonAdminRoles.forEach((role) => {
      expect(ROLE_PERMISSIONS[role]).not.toContain(PERMISSIONS.USERS_MANAGE_ROLES);
      expect(ROLE_PERMISSIONS[role]).not.toContain(PERMISSIONS.ADMIN_MANAGE);
      expect(ROLE_PERMISSIONS[role]).not.toContain(PERMISSIONS.USERS_DELETE);
    });
  });

  test('every role has a permission set and all permissions exist', () => {
    Object.values(ROLES).forEach((role) => {
      expect(ROLE_PERMISSIONS[role]).toBeDefined();
      ROLE_PERMISSIONS[role].forEach((p) => {
        expect(Object.values(PERMISSIONS)).toContain(p);
      });
    });
  });
});

describe('Module 3: RBAC middleware enforcement (users API)', () => {
  const { requirePermission } = require('../src/middleware/rbac');

  test('SUPER_ADMIN passes users.view / users.create / users.manage_roles', () => {
    ['users.view', 'users.create', 'users.manage_roles', 'users.delete'].forEach((perm) => {
      const middleware = requirePermission(perm);
      const req = createMockReq({ id: 'admin', role: ROLES.SUPER_ADMIN });
      const res = createMockRes();
      const next = jest.fn();
      middleware(req, res, next);
      expect(next).toHaveBeenCalled();
      next.mockClear();
    });
  });

  test('normal officer receives 403 for user-management APIs', () => {
    ['users.view', 'users.create', 'users.update', 'users.manage_roles'].forEach((perm) => {
      const middleware = requirePermission(perm);
      const req = createMockReq({ id: 'officer', role: ROLES.INVESTIGATION_OFFICER });
      const res = createMockRes();
      const next = jest.fn();
      middleware(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    });
  });

  test('missing token returns 401 on user-management APIs', () => {
    const middleware = requirePermission('users.view');
    const req = createMockReq(null);
    const res = createMockRes();
    const next = jest.fn();
    middleware(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});

describe('Module 3: UserService — create user', () => {
  test('SUPER_ADMIN can create a user and an audit log is produced', async () => {
    const created = mockUser({ role: ROLES.SENIOR_OFFICER, email: 'new@capstone.com' });
    User.create.mockResolvedValue(created);
    User.findOne.mockResolvedValue(null);

    const result = await userService.createUser(
      { name: 'New User', email: 'new@capstone.com', role: ROLES.SENIOR_OFFICER },
      adminUser(),
      createMockReq()
    );

    expect(User.create).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'new@capstone.com', role: ROLES.SENIOR_OFFICER })
    );
    expect(auditService.log).toHaveBeenCalledWith(
      'USER_CREATED',
      'super-admin-1',
      'User',
      created._id,
      expect.objectContaining({ email: 'new@capstone.com' }),
      expect.anything()
    );
    expect(result).toBeDefined();
  });

  test('non-admin cannot create users (403)', async () => {
    await expect(
      userService.createUser({ name: 'X', email: 'x@capstone.com' }, officerUser(), createMockReq())
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(User.create).not.toHaveBeenCalled();
  });

  test('role from frontend is never trusted for non-admins and defaults safely', async () => {
    const created = mockUser({ role: ROLES.INVESTIGATION_OFFICER });
    User.create.mockResolvedValue(created);
    User.findOne.mockResolvedValue(null);

    // Requestor is SUPER_ADMIN but passes an invalid role -> falls back to default
    await userService.createUser(
      { name: 'A', email: 'a@capstone.com', role: 'NOT_A_ROLE' },
      adminUser(),
      createMockReq()
    );
    const args = User.create.mock.calls[0][0];
    expect(args.role).toBe(ROLES.INVESTIGATION_OFFICER);
  });
});

describe('Module 3: UserService — change role', () => {
  test('SUPER_ADMIN can change a role and an audit log is produced', async () => {
    const target = mockUser({ role: ROLES.INVESTIGATION_OFFICER });
    User.findById.mockResolvedValue(target);
    User.countDocuments.mockResolvedValue(2);

    const result = await userService.changeRole('user-1', ROLES.SENIOR_OFFICER, adminUser(), createMockReq());

    expect(target.role).toBe(ROLES.SENIOR_OFFICER);
    expect(target.permissions).toEqual(ROLE_PERMISSIONS[ROLES.SENIOR_OFFICER]);
    expect(auditService.log).toHaveBeenCalledWith(
      'ROLE_CHANGED',
      'super-admin-1',
      'User',
      'user-1',
      expect.objectContaining({ from: ROLES.INVESTIGATION_OFFICER, to: ROLES.SENIOR_OFFICER }),
      expect.anything()
    );
    expect(result).toBeDefined();
  });

  test('normal officer cannot change role (403)', async () => {
    await expect(
      userService.changeRole('user-1', ROLES.SENIOR_OFFICER, officerUser(), createMockReq())
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('user cannot escalate themselves to SUPER_ADMIN (403)', async () => {
    const self = adminUser();
    const target = mockUser({ _id: 'super-admin-1', role: ROLES.SUPER_ADMIN });
    User.findById.mockResolvedValue(target);

    await expect(
      userService.changeRole('super-admin-1', ROLES.SUPER_ADMIN, self, createMockReq())
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('cannot change role of the last active SUPER_ADMIN away (400)', async () => {
    const target = mockUser({ _id: 'admin-1', role: ROLES.SUPER_ADMIN, isActive: true });
    User.findById.mockResolvedValue(target);
    User.countDocuments.mockResolvedValue(1);

    await expect(
      userService.changeRole('admin-1', ROLES.INVESTIGATION_OFFICER, adminUser(), createMockReq())
    ).rejects.toMatchObject({ message: /last active Super Admin/ });
  });

  test('invalid role is rejected (400)', async () => {
    User.findById.mockResolvedValue(mockUser());
    await expect(
      userService.changeRole('user-1', 'INVALID_ROLE', adminUser(), createMockReq())
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('Module 3: UserService — activate/deactivate', () => {
  test('cannot deactivate the last active SUPER_ADMIN (400)', async () => {
    const target = mockUser({ _id: 'admin-1', role: ROLES.SUPER_ADMIN, isActive: true });
    User.findById.mockResolvedValue(target);
    User.countDocuments.mockResolvedValue(1);

    await expect(
      userService.setUserStatus('admin-1', false, adminUser(), createMockReq())
    ).rejects.toMatchObject({ message: /last Super Admin/ });
  });

  test('cannot change own status (403)', async () => {
    const target = mockUser({ _id: 'officer-1', role: ROLES.INVESTIGATION_OFFICER });
    User.findById.mockResolvedValue(target);
    await expect(
      userService.setUserStatus('officer-1', false, officerUser(), createMockReq())
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  test('deactivating a normal user clears tokens and audits USER_DEACTIVATED', async () => {
    const target = mockUser({ _id: 'user-9', role: ROLES.INVESTIGATION_OFFICER, isActive: true });
    target.refreshTokens = ['tok'];
    User.findById.mockResolvedValue(target);

    const result = await userService.setUserStatus('user-9', false, adminUser(), createMockReq());
    expect(target.isActive).toBe(false);
    expect(target.refreshTokens).toEqual([]);
    expect(auditService.log).toHaveBeenCalledWith(
      'USER_DEACTIVATED',
      'super-admin-1',
      'User',
      'user-9',
      expect.anything(),
      expect.anything()
    );
    expect(result).toBeDefined();
  });

  test('deleteUser (deactivate) blocks last SUPER_ADMIN and audits otherwise', async () => {
    const target = mockUser({ _id: 'admin-1', role: ROLES.SUPER_ADMIN, isActive: true });
    User.findById.mockResolvedValue(target);
    User.countDocuments.mockResolvedValue(1);
    await expect(
      userService.deleteUser('admin-1', adminUser(), createMockReq())
    ).rejects.toMatchObject({ message: /last Super Admin/ });

    const normal = mockUser({ _id: 'user-8', role: ROLES.WOMEN_USER, isActive: true });
    normal.refreshTokens = ['tok'];
    User.findById.mockResolvedValue(normal);
    User.countDocuments.mockResolvedValue(2);
    await userService.deleteUser('user-8', adminUser(), createMockReq());
    expect(normal.isActive).toBe(false);
    expect(auditService.log).toHaveBeenCalledWith('USER_DEACTIVATED', 'super-admin-1', 'User', 'user-8', expect.anything(), expect.anything());
  });
});

describe('Module 3: UserService — permissions management', () => {
  test('SUPER_ADMIN can update permissions and an audit log is produced', async () => {
    const target = mockUser();
    User.findById.mockResolvedValue(target);

    const result = await userService.updatePermissions(
      'user-1',
      ['cases.view', 'cases.create'],
      adminUser(),
      createMockReq()
    );
    expect(target.permissions).toEqual(['cases.view', 'cases.create']);
    expect(auditService.log).toHaveBeenCalledWith(
      'PERMISSION_CHANGED',
      'super-admin-1',
      'User',
      'user-1',
      expect.objectContaining({ permissions: ['cases.view', 'cases.create'] }),
      expect.anything()
    );
    expect(result).toBeDefined();
  });

  test('invalid/unknown permissions are rejected (400)', async () => {
    await expect(
      userService.updatePermissions('user-1', ['admin.manage', 'totally.fake'], adminUser(), createMockReq())
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(User.findById).not.toHaveBeenCalled();
  });

  test('user cannot modify their own permissions (403)', async () => {
    await expect(
      userService.updatePermissions('officer-1', ['cases.view'], officerUser(), createMockReq())
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('Module 3: Sensitive changes create audit logs', () => {
  test('audit log called for every sensitive user operation', async () => {
    const target = mockUser({ _id: 'u1', role: ROLES.INVESTIGATION_OFFICER, isActive: false });
    User.findById.mockResolvedValue(target);
    User.create.mockResolvedValue(target);
    User.countDocuments.mockResolvedValue(2);
    User.findOne.mockResolvedValue(null);

    await userService.setUserStatus('u1', true, adminUser(), createMockReq());
    await userService.setUserStatus('u1', false, adminUser(), createMockReq());
    await userService.createUser({ name: 'N', email: 'n@capstone.com' }, adminUser(), createMockReq());
    await userService.changeRole('u1', ROLES.AUDITOR, adminUser(), createMockReq());

    const auditActions = auditService.log.mock.calls.map((call) => call[0]);
    expect(auditActions).toContain('USER_ACTIVATED');
    expect(auditActions).toContain('USER_DEACTIVATED');
    expect(auditActions).toContain('USER_CREATED');
    expect(auditActions).toContain('ROLE_CHANGED');
  });
});

describe('Module 3: Dashboard stats', () => {
  test('getStats returns aggregate counts and recent activity', async () => {
    User.countDocuments.mockResolvedValue(10);
    User.aggregate.mockResolvedValue([
      { role: 'SUPER_ADMIN', count: 1 },
      { role: 'INVESTIGATION_OFFICER', count: 9 },
    ]);
    User.find.mockReturnValue({
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockResolvedValue([mockUser()]),
      skip: jest.fn().mockReturnThis(),
    });

    const stats = await userService.getStats();
    expect(stats.total).toBe(10);
    expect(stats.active).toBe(10);
    expect(stats.inactive).toBe(10);
    expect(stats.byRole.SUPER_ADMIN).toBe(1);
    expect(Array.isArray(stats.recentUsers)).toBe(true);
    expect(stats.recentAudit).toBeDefined();
  });
});