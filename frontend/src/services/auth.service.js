import api from './api';
import { firebaseUsable } from './authCapabilities';

// Email is how DETECTRA identifies an account (User.email is unique and
// /auth/login is email + password), so it is normalised before it is sent.
// The domain is never rewritten and no part of the address is altered beyond
// surrounding whitespace and case, which are not significant in an address.
const normalizeEmail = (email) => String(email == null ? '' : email).trim().toLowerCase();

/**
 * User-facing copy for a Firebase Auth failure.
 *
 * `auth/email-already-in-use` is handled specially by the caller because it is
 * recoverable: the account exists in Firebase, so the user can prove ownership
 * with the password they already chose instead of being dead-ended.
 *
 * Nothing here ever returns a Firebase message, request payload, key or token -
 * the raw codes are for the console, the copy is for the person.
 */
const FIREBASE_ERROR_MESSAGES = {
  'auth/email-already-in-use':
    'This email is already registered. Please sign in instead.',
  'auth/invalid-email': 'Please enter a valid email address.',
  'auth/missing-email': 'Please enter your email address.',
  'auth/weak-password': 'Please choose a stronger password.',
  'auth/operation-not-allowed':
    'Email/password registration is currently unavailable. Please contact support.',
  'auth/api-key-not-valid':
    'Email/password registration is currently unavailable. Please contact support.',
  'auth/invalid-api-key':
    'Email/password registration is currently unavailable. Please contact support.',
  'auth/project-not-found':
    'Email/password registration is currently unavailable. Please contact support.',
  'auth/app-not-authorized':
    'Email/password registration is currently unavailable. Please contact support.',
  'auth/network-request-failed':
    'Unable to reach the authentication service. Check your internet connection and try again.',
  'auth/too-many-requests':
    'Too many registration attempts. Please wait and try again.',
  'auth/internal-error':
    'Unable to reach the authentication service. Please try again.',
  'auth/network-error':
    'Unable to reach the authentication service. Check your internet connection and try again.',
};

const GENERIC_AUTH_FAILURE =
  'We could not create your account. Please try again.';

// Development-only diagnostic. Deliberately logs the code and message the
// Firebase SDK returned and nothing else: no password, no confirm password, no
// ID token, no refresh token, no API key, no profile data.
const logAuthFailure = (error, context) => {
  if (process.env.NODE_ENV === 'production') return;
  const code = error && (error.code || error.name) ? error.code || error.name : 'unknown';
  const message = error && error.message ? error.message : String(error);
  // eslint-disable-next-line no-console
  console.warn(`[auth] ${context} failed: ${code} - ${message}`);
};

/**
 * Turn anything thrown during registration into a consistent shape the page can
 * render without inspecting Firebase or Axios internals:
 *   { code, message, status, isFirebaseError }
 *
 * A Firebase error has no `response`, which is why the old handler in
 * WomenSafetyRegisterPage fell through to the generic message and hid the real
 * cause behind a HTTP 400.
 */
const toAuthError = (error, fallback) => {
  if (error && error.__authError) return error;

  const code = error && error.code ? String(error.code) : '';
  const status = error && error.response ? error.response.status : undefined;
  const isFirebaseError = code.startsWith('auth/');

  // The server message is only trusted for a 4xx. Those are the responses this
  // API writes for the user (validation, conflict, throttle) and they are
  // already written to be shown. A 5xx message can be an infrastructure string
  // such as a database connection error, so it is never echoed back.
  const serverMessage =
    error && error.response && error.response.data && error.response.data.message;
  const isSafeToShow = status >= 400 && status < 500 && serverMessage;

  const DUPLICATE_HINT =
    'An account already exists with this email. Use “I Already Have an Account” to sign in.';

  let message;
  if (isFirebaseError && FIREBASE_ERROR_MESSAGES[code]) {
    message = FIREBASE_ERROR_MESSAGES[code];
  } else if (status === 409 && /already\s+registered/i.test(serverMessage || '')) {
    // A plain duplicate. Upgraded from the terse server text to guidance that
    // tells the person what to do next.
    message = DUPLICATE_HINT;
  } else if (isSafeToShow) {
    message = serverMessage;
  } else if (status === 409) {
    message = DUPLICATE_HINT;
  } else if (status === 429) {
    message = 'Too many registration attempts. Please wait and try again.';
  } else {
    message = fallback || GENERIC_AUTH_FAILURE;
  }

  const normalized = new Error(message);
  normalized.__authError = true;
  normalized.code = code || (status ? `http-${status}` : 'auth-unknown');
  normalized.status = status;
  normalized.isFirebaseError = isFirebaseError;
  return normalized;
};

/**
 * Firebase sign-in restricted to the Women Safety audience.
 *
 * The endpoint verifies the ID token AND requires role WOMEN_USER, so a staff
 * account's credentials cannot mint a session inside the survivor's product.
 */
async function loginFirebaseAsWomenSafety(email, password) {
  try {
    const { signInWithEmailAndPassword } = await import('../config/firebase');
    const { auth } = await import('../config/firebase');
    const userCredential = await signInWithEmailAndPassword(auth, email, password);
    const idToken = await userCredential.user.getIdToken();
    const response = await api.post('/auth/women-safety/firebase-login', { idToken });
    return response.data.data;
  } catch (error) {
    throw toAuthError(error);
  }
}

async function loginFirebase(email, password) {
  const { signInWithEmailAndPassword } = await import('../config/firebase');
  const { auth } = await import('../config/firebase');
  const userCredential = await signInWithEmailAndPassword(auth, email, password);
  const idToken = await userCredential.user.getIdToken();
  const response = await api.post('/auth/firebase-login', { idToken });
  return response.data.data;
}

async function loginNative(email, password) {
  const response = await api.post('/auth/login', { email, password });
  return response.data.data;
}

// Firebase client transport failures (offline network, blocked identitytoolkit,
// proxy/DNS issues) happen before any request reaches this API. Native login is
// served by the same backend and verifies the same credentials, so when the
// transport itself is unreachable we fall back instead of dead-ending the user.
const FIREBASE_TRANSPORT_ERRORS = new Set([
  'auth/network-request-failed',
  'auth/network-error',
  'auth/internal-error',
  'auth/timeout',
]);

const authService = {
  async login(email, password) {
    if (await firebaseUsable()) {
      try {
        return await loginFirebase(email, password);
      } catch (error) {
        if (error && FIREBASE_TRANSPORT_ERRORS.has(error.code)) {
          return loginNative(email, password);
        }
        throw error;
      }
    }
    return loginNative(email, password);
  },

  async register(data) {
    if (await firebaseUsable()) {
      const { auth } = await import('../config/firebase');
      const { createUserWithEmailAndPassword, updateProfile } = await import('../config/firebase');
      const userCredential = await createUserWithEmailAndPassword(auth, data.email, data.password);
      await updateProfile(userCredential.user, { displayName: data.name });
      const idToken = await userCredential.user.getIdToken();
      const response = await api.post('/auth/firebase-login', { idToken });
      return response.data.data;
    }
    const response = await api.post('/auth/register', data);
    return response.data.data;
  },

  /**
   * First-time Women Safety registration.
   *
   * Mirrors the provider switch in `register()` so both auth modes keep
   * working:
   *   - Firebase configured -> create the Firebase user exactly as normal
   *     registration does, exchange the ID token at the Women Safety
   *     registration endpoint, then attach the mobile number to the account.
   *   - Firebase not configured -> POST the women-safety endpoint, which
   *     delegates to the same backend authService.register used by
   *     /auth/register. That backend path already refuses every role except
   *     the existing WOMEN_USER and bootstraps the private SafetyProfile.
   *
   * Neither branch ever sends a role, so this cannot create a privileged
   * account, and neither branch performs or fakes an OTP.
   */
  async registerWomenSafety(data) {
    if (await firebaseUsable()) {
      const { auth } = await import('../config/firebase');
      const { createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile } =
        await import('../config/firebase');

      const email = normalizeEmail(data.email);
      const name = String(data.name || '').trim();
      const phone = String(data.phone || '').trim();

      let userCredential;
      try {
        userCredential = await createUserWithEmailAndPassword(auth, email, data.password);
      } catch (error) {
        logAuthFailure(error, 'createUserWithEmailAndPassword');

        // The address already has a Firebase account. This is NOT a dead end:
        // it is also the state a previous half-finished registration leaves
        // behind (Firebase account created, backend profile never provisioned).
        // The password the user just typed is proof of ownership, so sign in
        // and finish provisioning instead of asking them to abandon the form.
        if (error && error.code === 'auth/email-already-in-use') {
          try {
            userCredential = await signInWithEmailAndPassword(auth, email, data.password);
          } catch (signInError) {
            logAuthFailure(signInError, 'signInWithEmailAndPassword (recovery)');
            if (signInError && signInError.code === 'auth/wrong-password') {
              throw toAuthError(
                {
                  code: 'auth/email-already-in-use',
                  response: { status: 409 },
                },
                FIREBASE_ERROR_MESSAGES['auth/email-already-in-use']
              );
            }
            // The address is taken, but the reason the recovery sign-in failed
            // is usually actionable (throttled, offline). Report that instead of
            // repeating what they already know.
            throw toAuthError(signInError || error);
          }
        } else {
          throw toAuthError(error);
        }
      }

      try {
        await updateProfile(userCredential.user, { displayName: name });
      } catch (error) {
        // A display name is cosmetic. Never fail a real registration over it.
        logAuthFailure(error, 'updateProfile');
      }

      const idToken = await userCredential.user.getIdToken();

      // The Women Safety registration endpoint - not /auth/firebase-login.
      // firebase-login is a LOGIN endpoint and answers 403 "Account not
      // provisioned" for a brand-new Firebase uid, which is what stranded the
      // first attempt. This endpoint verifies the same token, creates or
      // recovers the WOMEN_USER, and is idempotent on retry.
      let session;
      try {
        const response = await api.post('/auth/women-safety/register', {
          name,
          phone,
          email,
          idToken,
        });
        session = response.data.data;
      } catch (error) {
        logAuthFailure(error, 'POST /auth/women-safety/register');
        throw toAuthError(error);
      }

      // The mobile number is a profile attribute, not a sign-in credential, so
      // it is written through the existing authenticated profile endpoint.
      // The session token is attached explicitly here because AuthContext has
      // not stored it in localStorage yet at this point, and the request
      // interceptor would otherwise send an anonymous request.
      try {
        await api.put(
          '/auth/profile',
          { name, phone },
          { headers: { Authorization: `Bearer ${session.token}` } }
        );
      } catch (error) {
        // The account exists and is usable; the number can be completed on the
        // safety-profile step. Never report a failure that did not happen.
        logAuthFailure(error, 'PUT /auth/profile');
      }

      return { ...session, user: { ...session.user, name, phone } };
    }

    try {
      const response = await api.post('/auth/women-safety/register', {
        name: String(data.name || '').trim(),
        phone: String(data.phone || '').trim(),
        email: normalizeEmail(data.email),
        password: data.password,
      });
      return response.data.data;
    } catch (error) {
      logAuthFailure(error, 'POST /auth/women-safety/register (native)');
      throw toAuthError(error);
    }
  },

  /**
   * Women Safety sign-in.
   *
   * A separate ENTRY POINT onto the same authentication architecture. It is not
   * a second auth backend and it cannot create an account — only
   * registerWomenSafety can, and that only ever makes a WOMEN_USER.
   *
   * The identifier is a mobile number OR an email. It is resolved to the stored
   * account on the SERVER (POST /auth/women-safety/login), which also refuses
   * any account that is not a WOMEN_USER. Nothing is synthesised here: the
   * client never guesses an email address out of a phone number, because that
   * would be a fabricated credential rather than a sign-in.
   *
   * When Firebase owns the credential, the identifier cannot be exchanged for a
   * Firebase ID token (that flow needs an email), so the server does the
   * verification. That is still the same authority chain: the browser only
   * proves identity through Firebase, and MongoDB still holds the role.
   */
  async loginWomenSafety(identifier, password) {
    const value = String(identifier == null ? '' : identifier).trim();
    if (!value) {
      throw toAuthError(new Error('Enter your mobile number or email address.'));
    }

    // When Firebase owns the credentials, the account has no bcrypt password for
    // the backend to compare. Signing in through Firebase first and presenting
    // the verified ID token to the Women-Safety-only Firebase endpoint is the
    // only path that works for those accounts — and it is still role-restricted
    // server-side.
    //
    // A MOBILE NUMBER cannot be exchanged for a Firebase ID token: the browser
    // would have to learn which email the number maps to, which is account
    // enumeration. So a phone sign-in stays on the native endpoint, and if such
    // an account is Firebase-owned it fails honestly rather than silently.
    if (value.includes('@') && (await firebaseUsable())) {
      return loginFirebaseAsWomenSafety(value, password);
    }

    try {
      const response = await api.post('/auth/women-safety/login', {
        identifier: value,
        password,
      });
      return response.data.data;
    } catch (error) {
      logAuthFailure(error, 'POST /auth/women-safety/login');
      throw toAuthError(error, 'That mobile number or email, and password, did not match an account.');
    }
  },

  async logout() {
    try {
      if (await firebaseUsable()) {
        const { auth } = await import('../config/firebase');
        const { signOut } = await import('../config/firebase');
        await signOut(auth);
      }
    } catch (err) {
      // Firebase sign out may fail if not connected
    }
    try {
      await api.post('/auth/logout');
    } catch (err) {
      // Backend logout may fail, ignore
    }
  },

  async verifyMFA(userId, code) {
    const response = await api.post('/auth/mfa/verify', { userId, code });
    return response.data;
  },

  async refreshToken() {
    if (await firebaseUsable()) {
      try {
        const { auth } = await import('../config/firebase');
        if (auth.currentUser) {
          const idToken = await auth.currentUser.getIdToken(true);
          const response = await api.post('/auth/firebase-login', { idToken });
          return response.data.data;
        }
      } catch (err) {
        // fall through
      }
    }
    throw new Error('No authenticated user');
  },

  async getProfile() {
    const response = await api.get('/auth/profile');
    return response.data;
  },

  async updateProfile(data) {
    const response = await api.put('/auth/profile', data);
    return response.data;
  },

  async changePassword(data) {
    const response = await api.put('/auth/change-password', data);
    return response.data;
  },

  onAuthStateChanged(callback) {
    // The capability check is asynchronous, but this method must hand back an
    // unsubscribe synchronously. So the guard is what makes that safe: a
    // component that unmounts before the server answers must never be called
    // back with a late Firebase user, which would resurrect a signed-out screen.
    let cancelled = false;

    firebaseUsable().then((usable) => {
      if (cancelled) return;
      if (!usable) {
        callback(null);
        return;
      }
      import('../config/firebase').then(({ auth, onAuthStateChanged }) => {
        if (cancelled) return;
        onAuthStateChanged(auth, callback);
      });
    });

    return () => {
      cancelled = true;
    };
  },
};

export default authService;
