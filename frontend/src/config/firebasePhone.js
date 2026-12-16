/**
 * Optional Firebase Phone Auth wiring for Women Safety mobile verification.
 *
 * STATUS IN THIS REPOSITORY: NOT ENABLED.
 *
 * Phone sign-in is switched on in the Firebase console, not in code, so this
 * module cannot be exercised until an operator enables it. Until then the
 * backend reports REQUIRES_CONFIGURATION and the UI shows that state instead of
 * asking the user for a code that would never arrive.
 *
 * TO ENABLE (both steps are required):
 *   1. Firebase console > Authentication > Sign-in method > enable "Phone".
 *      For local development, add test phone numbers under
 *      "Phone numbers for testing" — they appear in the code selector.
 *   2. backend/.env -> FIREBASE_PHONE_AUTH_ENABLED=true
 *
 * HOW THE FLOW WORKS
 *   Firebase sends the SMS from the CLIENT. The server never sends a code and
 *   never sees it: after the user types the code, the client SDK returns a
 *   Firebase ID token, which the backend verifies with the Admin SDK. That
 *   token is the only accepted proof of a verified number.
 *
 * The functions below are loaded lazily so that a build without phone auth
 * enabled still boots cleanly.
 */

/** True when the Firebase web config is present (same check as auth.service). */
export function isFirebaseConfigured() {
  const key = process.env.REACT_APP_FIREBASE_API_KEY;
  return Boolean(key && key !== 'YOUR_API_KEY' && key !== '');
}

/**
 * Send a verification SMS to `phone`.
 *
 * @param {string} phone            e.g. '+919876543210'
 * @param {string} containerId      id of the DOM element reCAPTCHA renders into
 * @returns {Promise<{confirm: (code: string) => Promise<string>}>}
 *          `confirm(code)` resolves to the Firebase ID token to POST to
 *          /safety-profile/phone-verification/confirm.
 */
export async function sendVerificationCode(phone, containerId) {
  if (!isFirebaseConfigured()) {
    throw new Error('Firebase is not configured on this deployment.');
  }
  const container = document.getElementById(containerId);
  if (!container) {
    throw new Error('Verification container is missing.');
  }

  // Imported dynamically: these symbols are unused unless phone auth is on.
  const { RecaptchaVerifier, signInWithPhoneNumber } = await import('firebase/auth');
  const { auth } = await import('./firebase');

  const verifier = new RecaptchaVerifier(auth, container, { size: 'normal' });
  return signInWithPhoneNumber(auth, phone, verifier);
}

/**
 * Turn a user-entered code into the ID token the backend verifies.
 *
 * @param {object} confirmationResult result of sendVerificationCode
 * @param {string} code               the 6-digit code the user typed
 * @returns {Promise<string>} Firebase ID token
 */
export async function confirmVerificationCode(confirmationResult, code) {
  if (!confirmationResult || typeof confirmationResult.confirm !== 'function') {
    throw new Error('No verification session. Please request a new code.');
  }
  const credential = await confirmationResult.confirm(String(code || '').trim());
  return credential.user.getIdToken();
}
