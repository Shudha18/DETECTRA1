/**
 * What sign-in methods can this DEPLOYMENT actually serve?
 *
 * THE BUG THIS EXISTS TO FIX
 * --------------------------
 * Every transport decision in auth.service.js used to be made from
 * `process.env.REACT_APP_FIREBASE_API_KEY`. That value is Firebase's PUBLIC web
 * key. It is printed into the shipped bundle and visible to anyone who opens
 * devtools, and all it proves is "a Firebase project exists" — not "this server
 * can verify a token".
 *
 * Those two facts came apart in a real deployment. The bundle had the public
 * key; the backend had no `FIREBASE_SERVICE_ACCOUNT`. So `register()` and
 * `login()` took the Firebase path, created or attempted a Firebase user, and
 * then the backend refused to provision it with a 500 "Firebase not
 * configured". The woman in front of the browser was shown a generic "We could
 * not create your account. Please try again." and had no way to tell that
 * nothing about her input was wrong. The failure was server configuration, and
 * the client had decided it could not possibly be.
 *
 * THE FIX
 * -------
 * The server is the only side that knows whether its Admin SDK is initialised,
 * so it says so at `GET /auth/config`, and the client obeys it. Firebase is
 * used only when BOTH sides are ready: the server can verify the idToken, AND
 * this bundle has a public key to obtain one with. Either one alone is not
 * enough, and either one alone used to be enough to break.
 *
 * A note on the failure path. If the capability request fails we assume native
 * (server-side JWT) rather than guessing. That is safe because the capability
 * endpoint and the login endpoint live on the same server: if the server is
 * answering sign-in requests at all, it is answering `/auth/config` too. So the
 * fallback only ever engages when the whole server is unreachable, and in that
 * case no transport choice would have worked anyway.
 */

import api from './api';

// What this build itself needs in order to talk to Firebase at all.
const clientHasFirebaseKey = () => {
  const key = process.env.REACT_APP_FIREBASE_API_KEY;
  return Boolean(key) && key !== 'YOUR_API_KEY' && key !== '';
};

const normalize = (raw) => ({
  password: raw?.password !== false,
  mobile: raw?.mobile !== false,
  firebase: raw?.firebase === true,
});

const SERVER_DEFAULTS = { password: true, mobile: true, firebase: false };

let cached = null;
let inflight = null;

/**
 * Resolve the deployment's capabilities, once.
 *
 * Safe to call from anywhere, any number of times: the result is cached for the
 * life of the page, and concurrent callers share a single request rather than
 * stampeding the endpoint.
 */
export function getAuthCapabilities({ refresh = false } = {}) {
  if (cached && !refresh) return Promise.resolve(cached);
  if (inflight) return inflight;

  // The request is started inside a .then() on purpose: if api.get throws
  // SYNCHRONOUSLY (a misconfigured interceptor, a stubbed client in a test, a
  // stripped adapter) that throw happens before the promise chain exists, so a
  // plain `api.get(...).catch()` would let it escape and break the sign-in that
  // asked the question. Here it becomes a normal rejection and is handled.
  inflight = Promise.resolve()
    .then(() => api.get('/auth/config'))
    .then((response) => {
      cached = normalize(response?.data?.data);
      return cached;
    })
    .catch(() => {
      // The server did not answer. Assume the path that needs nothing extra of
      // this deployment. See the note in the file header for why this is not
      // the same as "guess Firebase from the public key".
      cached = { ...SERVER_DEFAULTS };
      return cached;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

/**
 * May this client actually use the Firebase transport?
 *
 * True only when the SERVER can verify a token and the CLIENT can get one.
 */
export async function firebaseUsable(options) {
  if (!clientHasFirebaseKey()) return false;
  const capabilities = await getAuthCapabilities(options);
  return capabilities.firebase === true;
}

/** Seed the cache from a known answer (used by tests and app bootstrap). */
export function primeAuthCapabilities(capabilities) {
  cached = normalize(capabilities);
  return cached;
}

/** Forget the cached answer, so the next call asks the server again. */
export function resetAuthCapabilities() {
  cached = null;
  inflight = null;
}

/** The resolved answer, or null when it has not been fetched yet. */
export function peekAuthCapabilities() {
  return cached;
}