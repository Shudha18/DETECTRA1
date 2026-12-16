/**
 * Where a Women Safety sign-in is actually sent.
 *
 * This is the decision that decides whether a real user can sign in at all.
 * Firebase is used ONLY when both halves agree: this bundle holds a public key
 * to obtain an idToken, AND the server reports (GET /auth/config) that its
 * Admin SDK is initialised and can verify one. A public key on its own used to
 * be treated as sufficient, which meant a build with the key but a backend
 * without FIREBASE_SERVICE_ACCOUNT sent everyone down a path ending in a 500.
 *
 *   - server says Firebase unavailable -> the native endpoint, which compares a
 *     bcrypt password. Correct, because those accounts have one.
 *   - server says Firebase available + EMAIL -> Firebase first, then the
 *     verified ID token to the Women-Safety-ONLY endpoint. Required, because a
 *     Firebase-owned account stores no password hash for the backend.
 *   - server says Firebase available + MOBILE NUMBER -> still the native
 *     endpoint.
 *
 * The last case is a deliberate refusal to cheat. Exchanging a phone number for
 * an ID token would require the browser to learn which email that number maps
 * to, which is account enumeration. Phone sign-in stays native, and a
 * Firebase-owned account signing in by number fails honestly rather than
 * quietly becoming something weaker.
 */

jest.mock('../api', () => ({
  __esModule: true,
  default: { post: jest.fn(), get: jest.fn() },
}));

jest.mock('../../config/firebase', () => ({
  auth: {},
  signInWithEmailAndPassword: jest.fn(),
}));

const api = require('../api').default;
const firebaseConfig = require('../../config/firebase');
const authService = require('../auth.service').default;
const { primeAuthCapabilities, resetAuthCapabilities } = require('../authCapabilities');

/** The server's answer to "can you verify a Firebase token?". */
const serverCanVerifyTokens = (can) =>
  primeAuthCapabilities({ password: true, mobile: true, firebase: can });

const okSession = {
  data: {
    data: {
      token: 'jwt',
      refreshToken: 'refresh',
      user: { _id: 'w1', role: 'WOMEN_USER' },
    },
  },
};

let originalKey;

beforeEach(() => {
  jest.clearAllMocks();
  resetAuthCapabilities();
  originalKey = process.env.REACT_APP_FIREBASE_API_KEY;
  delete process.env.REACT_APP_FIREBASE_API_KEY;
  api.post.mockResolvedValue(okSession);
  firebaseConfig.signInWithEmailAndPassword.mockResolvedValue({
    user: { getIdToken: jest.fn().mockResolvedValue('firebase-id-token') },
  });
});

afterEach(() => {
  resetAuthCapabilities();
  if (originalKey === undefined) delete process.env.REACT_APP_FIREBASE_API_KEY;
  else process.env.REACT_APP_FIREBASE_API_KEY = originalKey;
});

describe('1. without Firebase configured the native endpoint is used', () => {
  beforeEach(() => serverCanVerifyTokens(false));
  test('an email address signs in against the bcrypt hash', async () => {
    await authService.loginWomenSafety('asha@example.test', 'Safety@123');

    expect(api.post).toHaveBeenCalledWith('/auth/women-safety/login', {
      identifier: 'asha@example.test',
      password: 'Safety@123',
    });
    expect(firebaseConfig.signInWithEmailAndPassword).not.toHaveBeenCalled();
  });

  test('a mobile number signs in the same way', async () => {
    await authService.loginWomenSafety('+91 98765 43210', 'Safety@123');

    expect(api.post).toHaveBeenCalledWith('/auth/women-safety/login', {
      identifier: '+91 98765 43210',
      password: 'Safety@123',
    });
    expect(api.post).not.toHaveBeenCalledWith(
      '/auth/women-safety/firebase-login',
      expect.anything()
    );
  });

  test('a placeholder Firebase key is treated as NOT configured', async () => {
    process.env.REACT_APP_FIREBASE_API_KEY = 'YOUR_API_KEY';
    serverCanVerifyTokens(true);
    await authService.loginWomenSafety('asha@example.test', 'Safety@123');
    expect(api.post).toHaveBeenCalledWith(
      '/auth/women-safety/login',
      expect.objectContaining({ identifier: 'asha@example.test' })
    );
  });
});

describe('2. with Firebase configured an email uses the token flow', () => {
  beforeEach(() => {
    process.env.REACT_APP_FIREBASE_API_KEY = 'AIzaSy-real-looking-key';
    serverCanVerifyTokens(true);
  });

  test('it signs in with Firebase, then presents the verified token', async () => {
    await authService.loginWomenSafety('asha@example.test', 'Safety@123');

    expect(firebaseConfig.signInWithEmailAndPassword).toHaveBeenCalledTimes(1);
    // NOT /auth/firebase-login: that endpoint has no audience restriction, so
    // using it here would let a staff account sign in to the safety product.
    expect(api.post).toHaveBeenCalledWith('/auth/women-safety/firebase-login', {
      idToken: 'firebase-id-token',
    });
    expect(api.post).not.toHaveBeenCalledWith('/auth/women-safety/login', expect.anything());
  });

  test('a Firebase failure becomes a readable auth error, never a fake session', async () => {
    firebaseConfig.signInWithEmailAndPassword.mockRejectedValue(
      Object.assign(new Error('Firebase: Error (auth/wrong-password).'), { code: 'auth/wrong-password' })
    );
    // It rejects with human copy rather than a raw SDK error, and — critically —
    // it does not fall through to the API and does not invent a session.
    await expect(
      authService.loginWomenSafety('asha@example.test', 'wrong')
    ).rejects.toThrow(/password|credential|sign in|try again/i);
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe('3. with Firebase configured a MOBILE NUMBER still uses the native endpoint', () => {
  beforeEach(() => {
    process.env.REACT_APP_FIREBASE_API_KEY = 'AIzaSy-real-looking-key';
    serverCanVerifyTokens(true);
  });

  test('it never tries to turn a number into an ID token', async () => {
    await authService.loginWomenSafety('+91 98765 43210', 'Safety@123');

    expect(api.post).toHaveBeenCalledWith('/auth/women-safety/login', {
      identifier: '+91 98765 43210',
      password: 'Safety@123',
    });
    // Asking Firebase to resolve the number would reveal which account it is.
    expect(firebaseConfig.signInWithEmailAndPassword).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalledWith(
      '/auth/women-safety/firebase-login',
      expect.anything()
    );
  });
});

describe('4. input validation happens before any network call', () => {
  test('an empty identifier never reaches the API', async () => {
    await expect(authService.loginWomenSafety('   ', 'Safety@123')).rejects.toBeDefined();
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe('5. a public key alone does not enable the Firebase path', () => {
  test('the server saying "I cannot verify tokens" wins over a real-looking key', async () => {
    // THE REGRESSION: this bundle has a genuine public key, and the backend has
    // no Admin SDK. The old code branched on the key alone, sent the sign-in
    // down the Firebase path, and the backend answered 500 "Firebase not
    // configured" — which the sign-in screen reported as a generic failure the
    // woman could do nothing about. Now the server's answer decides.
    process.env.REACT_APP_FIREBASE_API_KEY = 'AIzaSy-real-looking-key';
    serverCanVerifyTokens(false);

    await authService.loginWomenSafety('asha@example.test', 'Safety@123');

    expect(firebaseConfig.signInWithEmailAndPassword).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledWith(
      '/auth/women-safety/login',
      expect.objectContaining({ identifier: 'asha@example.test' })
    );
  });

  test('and the phone path is unaffected either way', async () => {
    process.env.REACT_APP_FIREBASE_API_KEY = 'AIzaSy-real-looking-key';
    serverCanVerifyTokens(false);

    await authService.loginWomenSafety('9876543210', 'Safety@123');

    expect(firebaseConfig.signInWithEmailAndPassword).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledWith(
      '/auth/women-safety/login',
      expect.objectContaining({ identifier: '9876543210' })
    );
  });
});
