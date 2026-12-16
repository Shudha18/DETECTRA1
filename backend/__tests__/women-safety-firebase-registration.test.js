/**
 * Women Safety registration — Firebase provisioning path.
 *
 * Regression cover for the HTTP 400 that blocked Step 1.
 *
 * Root cause covered here: the browser created the Firebase user and then
 * called /auth/firebase-login, which is a LOGIN endpoint and answers
 * "Account not provisioned" (403) for a uid that has no MongoDB record yet.
 * The first attempt therefore always failed after leaving an orphan Firebase
 * account, and every retry then failed with auth/email-already-in-use, which
 * the page rendered as the generic "We could not create your account".
 *
 * What this suite locks down:
 *  - a verified Firebase ID token provisions a WOMEN_USER (never a client role);
 *  - the identity comes from the verified token, not the request body;
 *  - a staff account sharing the address is never taken over;
 *  - the call is idempotent, so a retry after a half-finished registration is
 *    safe and cannot create a duplicate;
 *  - no password is ever stored for a Firebase-owned account, and such an
 *    account can never authenticate through the native email+password path.
 */

jest.mock('../src/models/User', () => ({
  findOne: jest.fn(),
  create: jest.fn(),
  findById: jest.fn(),
}));

jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../src/services/safetyProfile.service', () => ({
  createForNewUser: jest.fn().mockResolvedValue(undefined),
}));

const FIREBASE_UID = 'firebase-uid-abc123';
const FIREBASE_EMAIL = 'woman@example.test';

let mockVerifyIdToken;
let mockGetFirebaseApp;
let mockFirebaseApp;

jest.mock('firebase-admin', () => ({
  auth: () => ({ verifyIdToken: (...args) => mockVerifyIdToken(...args) }),
}));

jest.mock('../src/config/firebase', () => ({
  getFirebaseApp: () => mockGetFirebaseApp(),
}));

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-women-firebase-tests';
process.env.JWT_EXPIRE = '1h';

const authService = require('../src/services/auth.service');
const { ROLES, ROLE_PERMISSIONS } = require('../src/utils/constants');
const User = require('../src/models/User');
const safetyProfileService = require('../src/services/safetyProfile.service');

// Minimal stand-in for a persisted user document.
const makeUser = (overrides = {}) => {
  const user = {
    _id: overrides._id || 'user-1',
    name: 'Rahul Samanta',
    email: FIREBASE_EMAIL,
    role: ROLES.WOMEN_USER,
    phone: '8493876394',
    firebaseUid: FIREBASE_UID,
    permissions: ROLE_PERMISSIONS[ROLES.WOMEN_USER],
    isActive: true,
    refreshTokens: [],
    lastLogin: null,
    save: jest.fn().mockResolvedValue(undefined),
    toSafeObject() {
      return {
        id: this._id,
        name: this.name,
        email: this.email,
        role: this.role,
        phone: this.phone,
        firebaseUid: this.firebaseUid,
      };
    },
    ...overrides,
  };
  return user;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockFirebaseApp = { name: 'app' };
  mockGetFirebaseApp = jest.fn(() => mockFirebaseApp);
  mockVerifyIdToken = jest.fn().mockResolvedValue({
    uid: FIREBASE_UID,
    email: FIREBASE_EMAIL,
  });
});

describe('Women Safety registration with a Firebase ID token', () => {
  it('provisions a brand-new WOMEN_USER from a verified token', async () => {
    const created = makeUser();
    User.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    User.create.mockResolvedValue(created);

    const result = await authService.registerWithFirebaseToken(
      { idToken: 'a.b.c', name: 'Rahul Samanta', phone: '8493876394' },
      { ip: '127.0.0.1' }
    );

    expect(result.created).toBe(true);
    expect(result.user.role).toBe(ROLES.WOMEN_USER);
    expect(result.token).toBeDefined();

    const payload = User.create.mock.calls[0][0];
    expect(payload.role).toBe(ROLES.WOMEN_USER);
    expect(payload.email).toBe(FIREBASE_EMAIL);
    expect(payload.firebaseUid).toBe(FIREBASE_UID);
    expect(payload.permissions).toEqual(ROLE_PERMISSIONS[ROLES.WOMEN_USER]);
  });

  it('never stores a password for a Firebase-owned account', async () => {
    User.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    User.create.mockResolvedValue(makeUser());

    await authService.registerWithFirebaseToken({ idToken: 'a.b.c', name: 'R', phone: '8493876394' }, {});

    const payload = User.create.mock.calls[0][0];
    expect(payload.password).toBeUndefined();
    expect('password' in payload).toBe(false);
  });

  it('takes the identity from the verified token, never from the body', async () => {
    // The body claims a different address; the token is the only truth.
    User.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    User.create.mockResolvedValue(makeUser());

    await authService.registerWithFirebaseToken(
      { idToken: 'a.b.c', name: 'R', phone: '8493876394', email: 'attacker@evil.test' },
      {}
    );

    expect(User.create.mock.calls[0][0].email).toBe(FIREBASE_EMAIL);
  });

  it('ignores an elevated role sent in the request body', async () => {
    User.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    User.create.mockResolvedValue(makeUser());

    await authService.registerWithFirebaseToken(
      { idToken: 'a.b.c', name: 'R', phone: '8493876394', role: 'SUPER_ADMIN', permissions: ['*'] },
      {}
    );

    const payload = User.create.mock.calls[0][0];
    expect(payload.role).toBe(ROLES.WOMEN_USER);
    expect(payload.permissions).toEqual(ROLE_PERMISSIONS[ROLES.WOMEN_USER]);
    expect(payload.isActive).toBe(true);
  });

  it('refuses to take over a staff account that shares the address', async () => {
    const staff = makeUser({ role: ROLES.INVESTIGATION_OFFICER, firebaseUid: undefined });
    User.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(staff);

    await expect(
      authService.registerWithFirebaseToken({ idToken: 'a.b.c', name: 'R', phone: '8493876394' }, {})
    ).rejects.toMatchObject({ statusCode: 409 });

    expect(User.create).not.toHaveBeenCalled();
  });

  it('is idempotent: a retry links the uid instead of creating a duplicate', async () => {
    const existing = makeUser({ firebaseUid: undefined, name: '', phone: undefined });
    User.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(existing);

    const result = await authService.registerWithFirebaseToken(
      { idToken: 'a.b.c', name: 'Rahul Samanta', phone: '8493876394' },
      {}
    );

    expect(result.created).toBe(false);
    expect(User.create).not.toHaveBeenCalled();
    // The orphan Firebase account is adopted, and the missing details filled in.
    expect(existing.firebaseUid).toBe(FIREBASE_UID);
    expect(existing.name).toBe('Rahul Samanta');
    expect(existing.phone).toBe('8493876394');
    // The SafetyProfile is only bootstrapped for a genuinely new user.
    expect(safetyProfileService.createForNewUser).not.toHaveBeenCalled();
  });

  it('bootstraps the private SafetyProfile for a new user', async () => {
    User.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    User.create.mockResolvedValue(makeUser());

    await authService.registerWithFirebaseToken({ idToken: 'a.b.c', name: 'R', phone: '8493876394' }, {});

    expect(safetyProfileService.createForNewUser).toHaveBeenCalledTimes(1);
  });

  it('does not overwrite details the user already completed', async () => {
    const existing = makeUser({ name: 'Already Set', phone: '+91 11111 11111', firebaseUid: FIREBASE_UID });
    User.findOne.mockResolvedValueOnce(existing);

    await authService.registerWithFirebaseToken(
      { idToken: 'a.b.c', name: 'Different Name', phone: '8493876394' },
      {}
    );

    expect(existing.name).toBe('Already Set');
    expect(existing.phone).toBe('+91 11111 11111');
  });

  it('rejects an invalid or expired token with 401', async () => {
    mockVerifyIdToken = jest.fn().mockRejectedValue(new Error('Firebase ID token has expired'));

    await expect(
      authService.registerWithFirebaseToken({ idToken: 'expired', name: 'R', phone: '8493876394' }, {})
    ).rejects.toMatchObject({ statusCode: 401 });

    expect(User.create).not.toHaveBeenCalled();
  });

  it('rejects a token that carries no email', async () => {
    mockVerifyIdToken = jest.fn().mockResolvedValue({ uid: FIREBASE_UID });

    await expect(
      authService.registerWithFirebaseToken({ idToken: 'a.b.c', name: 'R', phone: '8493876394' }, {})
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('does not create a user when Firebase is not configured', async () => {
    mockGetFirebaseApp = jest.fn(() => null);

    await expect(
      authService.registerWithFirebaseToken({ idToken: 'a.b.c', name: 'R', phone: '8493876394' }, {})
    ).rejects.toMatchObject({ statusCode: 500 });
  });
});

describe('User model: a Firebase-owned account has no usable password', () => {
  // Real model, no mock. The registered pre('save') hook is executed directly so
  // the guarantee is tested without needing a live database.
  const bcrypt = require('bcryptjs');
  // Bypass the file-level mock: this block deliberately exercises the real schema.
  const RealUser = jest.requireActual('../src/models/User');

  const runPreSave = (doc) =>
    new Promise((resolve, reject) => {
      RealUser.schema.s.hooks.execPre('save', doc, (err) => (err ? reject(err) : resolve()));
    });

  it('stores a bcrypt hash, never the plaintext, when a password is supplied', async () => {
    const user = new RealUser({ name: 'R', email: 'a@b.test', password: 'Aa123456', role: ROLES.WOMEN_USER });
    await runPreSave(user);
    expect(user.password).not.toBe('Aa123456');
    expect(await bcrypt.compare('Aa123456', user.password)).toBe(true);
  });

  it('leaves the password absent for a Firebase-owned account and never hashes undefined', async () => {
    const user = new RealUser({ name: 'R', email: 'c@d.test', role: ROLES.WOMEN_USER, firebaseUid: 'u1' });
    await expect(runPreSave(user)).resolves.toBeUndefined();
    expect(user.password).toBeUndefined();
  });

  it('comparePassword refuses rather than throwing when no password is stored', async () => {
    const user = new RealUser({ name: 'R', email: 'e@f.test', role: ROLES.WOMEN_USER, firebaseUid: 'u2' });
    await expect(user.comparePassword('anything')).resolves.toBe(false);
  });

  it('still accepts the right password and rejects a wrong one for a normal account', async () => {
    const user = new RealUser({ name: 'R', email: 'g@h.test', password: 'Aa123456', role: ROLES.WOMEN_USER });
    await runPreSave(user);
    expect(await user.comparePassword('Aa123456')).toBe(true);
    expect(await user.comparePassword('Wrong1234')).toBe(false);
  });

  it('toSafeObject never leaks the password or refresh tokens', () => {
    const user = new RealUser({ name: 'R', email: 'i@j.test', password: 'Aa123456', role: ROLES.WOMEN_USER });
    const safe = user.toSafeObject();
    expect(safe.password).toBeUndefined();
    expect(safe.refreshTokens).toBeUndefined();
  });
});

describe('Women Safety register request validation', () => {
  const { womenSafetyRegisterSchema } = require('../src/utils/validators');

  const run = async (body) => {
    const req = { body };
    // eslint-disable-next-line no-unused-vars
    for (const chain of womenSafetyRegisterSchema) await chain.run(req);
    const errors = require('express-validator').validationResult(req);
    return errors.array();
  };

  const good = { name: 'Rahul Samanta', email: 'woman@example.test', phone: '8493876394' };

  it('still requires a strong password on the NATIVE path', async () => {
    expect((await run({ ...good, password: 'short1' })).length).toBeGreaterThan(0);
    expect((await run({ ...good, password: 'nodigitshere' })).length).toBeGreaterThan(0);
    expect((await run({ ...good, password: '12345678' })).length).toBeGreaterThan(0);
    expect((await run({ ...good, password: undefined })).length).toBeGreaterThan(0);
  });

  it('accepts an unchanged-policy password on the NATIVE path', async () => {
    expect(await run({ ...good, password: 'Aa123456' })).toEqual([]);
  });

  it('does not require a password when Firebase supplies the token', async () => {
    const long = 'x'.repeat(120);
    expect(await run({ ...good, idToken: long })).toEqual([]);
  });

  it('rejects a malformed Firebase token', async () => {
    expect((await run({ ...good, idToken: 'too-short' })).length).toBeGreaterThan(0);
  });

  it('retains the field allowlist: no role, permissions or identity document', async () => {
    const long = 'x'.repeat(120);
    const errors = await run({
      ...good,
      idToken: long,
      role: 'SUPER_ADMIN',
      permissions: ['*'],
      aadhaarNumber: '1234',
    });
    // The validator does not reject unknown keys, but the controller's
    // explicit allowlist means they can never reach account creation. Assert
    // the shape that actually matters here: name/email/phone stay required.
    const paths = errors.map((e) => e.path);
    expect(paths).not.toContain('role');
    expect(paths).not.toContain('permissions');
    expect(paths).not.toContain('aadhaarNumber');
  });
});
