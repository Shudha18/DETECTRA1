/**
 * Women Safety sign-in when Firebase owns the credentials.
 *
 * WHEN FIREBASE IS CONFIGURED, registration provisions the account through
 * Firebase and stores NO bcrypt password. The native
 * `/auth/women-safety/login` endpoint compares a password hash, so it CANNOT
 * authenticate those accounts — the safety sign-in page would reject a valid
 * user. Those sign-ins therefore go through Firebase and present a verified ID
 * token to a Women-Safety-ONLY Firebase endpoint.
 *
 * What this suite locks down:
 *  - the credential work is REUSED (loginWithFirebase), not reimplemented;
 *  - the audience is enforced on the SERVER, so the browser cannot widen it;
 *  - a staff account is refused a token in the survivor's product;
 *  - the refusal is audited with the real role but never returned to the client;
 *  - a successful WOMEN_USER sign-in returns the normal token pair.
 */

jest.mock('../src/models/User', () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  create: jest.fn(),
  findById: jest.fn(),
}));

jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../src/services/safetyProfile.service', () => ({
  createForNewUser: jest.fn().mockResolvedValue(undefined),
}));

let mockVerifyIdToken;
let mockGetFirebaseApp;

jest.mock('firebase-admin', () => ({
  auth: () => ({ verifyIdToken: (...args) => mockVerifyIdToken(...args) }),
}));

jest.mock('../src/config/firebase', () => ({
  getFirebaseApp: () => mockGetFirebaseApp(),
}));

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-women-firebase-login';
process.env.JWT_EXPIRE = '1h';

const authService = require('../src/services/auth.service');
const { ROLES } = require('../src/utils/constants');
const User = require('../src/models/User');
const auditService = require('../src/services/audit.service');

const FIREBASE_UID = 'firebase-uid-women-1';

function makeUser(overrides = {}) {
  return {
    _id: 'user-w1',
    name: 'Asha Rao',
    email: 'asha@example.test',
    phone: '+91 98765 43210',
    role: ROLES.WOMEN_USER,
    isActive: true,
    firebaseUid: FIREBASE_UID,
    refreshTokens: [],
    toSafeObject() {
      return { _id: this._id, name: this.name, email: this.email, role: this.role };
    },
    save: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  User.findOne.mockReset();
  User.find.mockReset();
  mockVerifyIdToken = jest.fn().mockResolvedValue({
    uid: FIREBASE_UID,
    email: 'asha@example.test',
  });
  mockGetFirebaseApp = jest.fn().mockReturnValue({ name: 'test-app' });
});

describe('1. a WOMEN_USER signs in through Firebase', () => {
  test('it issues the same token pair as every other login', async () => {
    const user = makeUser();
    User.findOne.mockResolvedValueOnce(user);

    const result = await authService.loginWomenSafetyWithFirebase('valid-token');

    expect(result.token).toEqual(expect.any(String));
    expect(result.refreshToken).toEqual(expect.any(String));
    expect(result.user.role).toBe(ROLES.WOMEN_USER);
    expect(result.user.password).toBeUndefined();
  });

  test('it verifies the ID token rather than trusting the request', async () => {
    User.findOne.mockResolvedValue(makeUser());
    await authService.loginWomenSafetyWithFirebase('tampered-token');
    expect(mockVerifyIdToken).toHaveBeenCalledWith('tampered-token');
  });

  test('the account is found by verified Firebase UID, not by an emailed field', async () => {
    User.findOne.mockResolvedValue(makeUser());
    await authService.loginWomenSafetyWithFirebase('valid-token');
    expect(User.findOne).toHaveBeenCalledWith({ firebaseUid: FIREBASE_UID });
  });
});

describe('2. a staff account cannot obtain a session in the survivor product', () => {
  const internalRoles = [
    ROLES.SUPER_ADMIN,
    ROLES.INVESTIGATION_OFFICER,
    ROLES.SENIOR_OFFICER,
    ROLES.SUPER_OFFICER,
    ROLES.FORENSIC_OFFICER,
    ROLES.LEGAL_OFFICER,
    ROLES.COURT_USER,
    ROLES.AUDITOR,
    ROLES.SAFETY_RESPONDER,
    ROLES.READ_ONLY_OFFICER,
  ];

  test.each(internalRoles)('%s is refused', async (role) => {
    User.findOne.mockResolvedValue(makeUser({ role }));
    await expect(authService.loginWomenSafetyWithFirebase('valid-token')).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  test('the refusal reports the same generic message as a wrong password', async () => {
    // Otherwise "wrong password" vs "you are staff" becomes an account-type oracle.
    User.findOne.mockResolvedValue(makeUser({ role: ROLES.LEGAL_OFFICER }));
    const roleErr = await authService.loginWomenSafetyWithFirebase('valid-token').catch((e) => e);
    expect(roleErr.message).toBe('Invalid credentials');
  });

  test('it is audited with the real role, for the audit trail only', async () => {
    User.findOne.mockResolvedValue(makeUser({ role: ROLES.SAFETY_RESPONDER }));
    await authService.loginWomenSafetyWithFirebase('valid-token').catch(() => {});

    const logged = auditService.log.mock.calls.map((c) => JSON.stringify(c)).join(' ');
    expect(logged).toContain('not_women_user');
    expect(logged).toContain('SAFETY_RESPONDER');
    expect(logged).toContain('women_safety');
  });
});

describe('3. honest failures', () => {
  test('an invalid ID token surfaces the verifier error, not a fake success', async () => {
    mockVerifyIdToken.mockRejectedValue(new Error('Firebase ID token has expired'));
    await expect(authService.loginWomenSafetyWithFirebase('expired')).rejects.toThrow();
  });

  test('a Firebase account with no DETECTRA record is not signed in', async () => {
    User.findOne.mockResolvedValue(null);
    await expect(authService.loginWomenSafetyWithFirebase('valid-token')).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  test('a deactivated account is refused', async () => {
    User.findOne.mockResolvedValue(makeUser({ isActive: false }));
    await expect(authService.loginWomenSafetyWithFirebase('valid-token')).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  test('when Firebase is not configured at all it says so', async () => {
    mockGetFirebaseApp.mockReturnValue(null);
    await expect(authService.loginWomenSafetyWithFirebase('valid-token')).rejects.toMatchObject({
      statusCode: 500,
    });
  });
});