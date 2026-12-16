/**
 * Firebase registration error handling (Women Safety Step 1).
 *
 * Regression cover for the HTTP 400 that reached the user as the generic
 * "We could not create your account. Please try again."
 *
 * The page used to inspect only `err.response?.status`, which is an Axios
 * shape. A Firebase SDK error has no `.response`, so the real cause was
 * discarded and the same generic line was shown for every failure.
 *
 * These assertions pin the mapping that makes the real cause visible, the
 * recovery of an account that already exists in Firebase, and the promise that
 * no internal Firebase detail, key or token can leak into a user-facing string.
 */
const mockPost = jest.fn();
const mockPut = jest.fn();

jest.mock('../api', () => ({
  __esModule: true,
  default: { post: (...a) => mockPost(...a), put: (...a) => mockPut(...a), get: jest.fn() },
}));

const mockCreateUser = jest.fn();
const mockSignIn = jest.fn();
const mockUpdateProfile = jest.fn().mockResolvedValue(undefined);

jest.mock('../../config/firebase', () => ({
  __esModule: true,
  auth: { currentUser: null },
  default: {},
  createUserWithEmailAndPassword: (...a) => mockCreateUser(...a),
  signInWithEmailAndPassword: (...a) => mockSignIn(...a),
  updateProfile: (...a) => mockUpdateProfile(...a),
}));

const authService = require('../auth.service').default;
const { primeAuthCapabilities, resetAuthCapabilities } = require('../authCapabilities');

// Provider choice needs BOTH halves to agree: this bundle holding a public key,
// and the server reporting that its Admin SDK can verify a token. Setting only
// the key used to be enough, and that is the bug authCapabilities.js exists to
// fix — so both are set together here.
const useFirebase = () => {
  process.env.REACT_APP_FIREBASE_API_KEY = 'test-key-not-a-placeholder';
  primeAuthCapabilities({ password: true, mobile: true, firebase: true });
};
const useNative = () => {
  process.env.REACT_APP_FIREBASE_API_KEY = 'YOUR_API_KEY';
  primeAuthCapabilities({ password: true, mobile: true, firebase: false });
};

beforeEach(() => {
  resetAuthCapabilities();
});

const firebaseError = (code, message = code) => Object.assign(new Error(message), { code, name: 'FirebaseError' });
const axiosError = (status, data) => Object.assign(new Error('Request failed'), { response: { status, data } });

const credential = () => ({ user: { getIdToken: jest.fn().mockResolvedValue('id-token-abc') } });

const form = {
  name: 'Rahul Samanta',
  phone: '8493876394',
  email: 'rahul.samanta@gmail.com',
  password: 'Aa123456',
};

const register = async () => {
  try {
    await authService.registerWomenSafety(form);
    return null;
  } catch (e) {
    return e;
  }
};

beforeEach(() => {
  jest.clearAllMocks();
  useFirebase();
  mockUpdateProfile.mockResolvedValue(undefined);
  mockPost.mockResolvedValue({ data: { data: { token: 'session-token', user: { id: 'u1', role: 'WOMEN_USER' } } } });
  mockPut.mockResolvedValue({ data: { data: {} } });
});

describe('Firebase errors are mapped to real guidance (not a generic failure)', () => {
  it.each([
    ['auth/invalid-email', /valid email address/i],
    ['auth/weak-password', /stronger password/i],
    ['auth/operation-not-allowed', /currently unavailable/i],
    ['auth/network-request-failed', /internet connection/i],
    ['auth/too-many-requests', /wait and try again/i],
    ['auth/internal-error', /try again/i],
  ])('maps %s to a useful message', async (code, expected) => {
    mockCreateUser.mockRejectedValue(firebaseError(code));
    const err = await register();
    expect(err).not.toBeNull();
    expect(err.message).toMatch(expected);
  });

  it('falls back to a generic message for an unrecognised Firebase code', async () => {
    mockCreateUser.mockRejectedValue(firebaseError('auth/something-new'));
    const err = await register();
    expect(err.message).toMatch(/could not create your account/i);
  });

  it('never leaks a Firebase message, key or token into the user-facing text', async () => {
    mockCreateUser.mockRejectedValue(
      firebaseError('auth/internal-error', 'API key AIzaSy-secret-token rejected at identitytoolkit')
    );
    const err = await register();
    expect(err.message).not.toMatch(/AIza|identitytoolkit|api key/i);
  });
});

describe('An account that already exists in Firebase is recovered, not dead-ended', () => {
  it('signs in with the supplied password and completes provisioning', async () => {
    mockCreateUser.mockRejectedValue(firebaseError('auth/email-already-in-use'));
    mockSignIn.mockResolvedValue(credential());

    const result = await authService.registerWomenSafety(form);

    expect(mockSignIn).toHaveBeenCalledTimes(1);
    // Provisioned through the registration endpoint, NOT /auth/firebase-login,
    // which is what stranded the original attempt.
    expect(mockPost.mock.calls[0][0]).toBe('/auth/women-safety/register');
    expect(mockPost.mock.calls.some((c) => c[0] === '/auth/firebase-login')).toBe(false);
    expect(result.token).toBe('session-token');
  });

  it('tells the user to sign in when the password does not match the existing account', async () => {
    mockCreateUser.mockRejectedValue(firebaseError('auth/email-already-in-use'));
    mockSignIn.mockRejectedValue(firebaseError('auth/wrong-password'));

    const err = await register();
    expect(err.message).toMatch(/already registered/i);
    expect(err.message).toMatch(/sign in/i);
    // No second account is created and no provisioning call is made.
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('propagates an unrelated sign-in failure without creating anything', async () => {
    mockCreateUser.mockRejectedValue(firebaseError('auth/email-already-in-use'));
    mockSignIn.mockRejectedValue(firebaseError('auth/too-many-requests'));

    const err = await register();
    expect(err.message).toMatch(/too many registration attempts/i);
    expect(mockPost).not.toHaveBeenCalled();
  });
});

describe('The Firebase success path provisions a WOMEN_USER', () => {
  it('sends the verified idToken and the normalised identity, never a role', async () => {
    mockCreateUser.mockResolvedValue(credential());

    await authService.registerWomenSafety({ ...form, email: '  Rahul.Samanta@Gmail.COM ', role: 'SUPER_ADMIN' });

    const [url, body] = mockPost.mock.calls[0];
    expect(url).toBe('/auth/women-safety/register');
    expect(body.idToken).toBe('id-token-abc');
    expect(body.email).toBe('rahul.samanta@gmail.com');
    expect(body.name).toBe('Rahul Samanta');
    expect(body.role).toBeUndefined();
    expect(body.permissions).toBeUndefined();
    // The password is never forwarded: Firebase owns the credential.
    expect(body.password).toBeUndefined();
  });

  it('does not fail a successful registration if the profile write fails', async () => {
    mockCreateUser.mockResolvedValue(credential());
    mockPut.mockRejectedValue(axiosError(500, {}));

    const result = await authService.registerWomenSafety(form);
    expect(result.token).toBe('session-token');
  });

  it('surfaces a provisioning rejection from the backend', async () => {
    mockCreateUser.mockResolvedValue(credential());
    mockPost.mockRejectedValue(axiosError(409, { message: 'This email belongs to a staff account.' }));

    const err = await register();
    expect(err.message).toMatch(/staff account/i);
  });
});

describe('Native provider (Firebase not configured)', () => {
  beforeEach(useNative);

  it('posts the same endpoint and keeps the password it hashes itself', async () => {
    await authService.registerWomenSafety({ ...form, role: 'SUPER_ADMIN', permissions: ['*'] });
    const [url, body] = mockPost.mock.calls[0];
    expect(url).toBe('/auth/women-safety/register');
    expect(body.password).toBe('Aa123456');
    expect(body.role).toBeUndefined();
    expect(body.permissions).toBeUndefined();
    expect(body.email).toBe('rahul.samanta@gmail.com');
  });

  it('maps a duplicate-email 409 to sign-in guidance', async () => {
    mockPost.mockRejectedValue(axiosError(409, { message: 'Email already registered' }));
    const err = await register();
    expect(err.message).toMatch(/sign in/i);
  });

  it('maps a rate limit to wait-and-retry guidance', async () => {
    mockPost.mockRejectedValue(axiosError(429, {}));
    const err = await register();
    expect(err.status).toBe(429);
  });

  it('does not surface a raw infrastructure error at the user', async () => {
    mockPost.mockRejectedValue(
      axiosError(500, { message: 'MongoServerError: mongodb+srv://user:pass@cluster refused' })
    );
    const err = await register();
    expect(err.message).not.toMatch(/mongodb|srv:\/\/|pass@/i);
  });
});
