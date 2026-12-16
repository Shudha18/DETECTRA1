const {
  PHONE_VERIFICATION_STATUSES,
  PHONE_VERIFICATION_PROVIDERS,
} = require('../utils/constants');
const logger = require('../utils/logger');

/**
 * Mobile verification provider abstraction.
 *
 * WHY THIS EXISTS
 * ----------------
 * Mobile verification must be REAL. A first-time user who is told "we sent a
 * code" must actually receive a code from a real provider, and the server must
 * be able to prove the number was verified. This service therefore never
 * fabricates an OTP, never accepts a client-declared code, and never marks a
 * number VERIFIED on the client's say-so.
 *
 * If no provider is configured, the service reports
 * REQUIRES_CONFIGURATION and the API answers 503. The woman can still finish
 * registration and use every other safety feature; only the "number confirmed"
 * badge stays honest.
 *
 * HOW FIREBASE PHONE AUTH ACTUALLY WORKS
 * --------------------------------------
 * Firebase Phone Auth is a CLIENT flow: the browser calls
 * `signInWithPhoneNumber` behind a reCAPTCHA, the user types the SMS code, and
 * the client library returns a Firebase ID token. The Firebase Admin SDK
 * cannot send an SMS. So the server's job is to VERIFY that ID token, not to
 * issue the code:
 *
 *   client: startVerification -> server marks PENDING, returns provider config
 *   client: signInWithPhoneNumber + user enters code (Firebase sends the SMS)
 *   client: confirmVerification(idToken) -> server verifies the token signature
 *                                           with firebase-admin and checks that
 *                                           the token's phone_number matches
 *                                           the profile's mobile number.
 *
 * The verified `phone_number` claim comes from Firebase, never from the request
 * body, so a user cannot verify someone else's number.
 *
 * The provider is chosen by the deployment operator. The only implementation in
 * Part 1 is FIREBASE; adding an SMS gateway later means adding a provider
 * object here and nothing else changes.
 */

const httpError = (message, statusCode, code, details) =>
  Object.assign(new Error(message), { statusCode, code, details });

/** Normalise to an E.164-ish value. Mirrors emergency.service._normalizePhone. */
const normalizePhone = (raw) => {
  const rawStr = typeof raw === 'string' ? raw.trim() : '';
  if (!rawStr || rawStr.length > 40) return null;
  if (!/^[0-9+\s()\-.]+$/.test(rawStr)) return null;
  const normalized = rawStr.replace(/[\s()\-.]+/g, '');
  if (!/^\+?\d{7,15}$/.test(normalized)) return null;
  return normalized;
};

/**
 * Provider contract (every provider must implement all of these):
 *   name          -> PHONE_VERIFICATION_PROVIDERS value
 *   isConfigured  -> { configured: boolean, reason?: string }
 *   start         -> provider-specific handoff payload for the client
 *   confirm       -> { verified, uid, phone } | throws httpError
 */
class FirebasePhoneProvider {
  constructor() {
    this.name = PHONE_VERIFICATION_PROVIDERS.FIREBASE;
  }

  /**
   * Firebase Phone Auth is enabled in the Firebase console, not in this
   * codebase, so it cannot be auto-detected. The operator opts in explicitly
   * with FIREBASE_PHONE_AUTH_ENABLED=true once BOTH of these are true:
   *   1. "Phone" is enabled under Firebase console -> Authentication -> Sign-in
   *      method, with a test phone number list configured for local dev.
   *   2. The frontend has RecaptchaVerifier + signInWithPhoneNumber wired in
   *      frontend/src/config/firebase.js.
   * Until then we report REQUIRES_CONFIGURATION rather than guess.
   */
  isConfigured() {
    if (String(process.env.FIREBASE_PHONE_AUTH_ENABLED || '').toLowerCase() !== 'true') {
      return {
        configured: false,
        reason:
          'Mobile verification is not enabled on this deployment. Set FIREBASE_PHONE_AUTH_ENABLED=true and enable Phone sign-in in the Firebase console.',
      };
    }
    return { configured: true };
  }

  /**
   * The server never sends the SMS (it cannot). It returns the provider
   * handoff the client needs to run the real Firebase flow.
   */
  start() {
    return {
      provider: this.name,
      transport: 'FIREBASE_CLIENT_SDK',
      // The client must not be handed a list of test numbers or any code.
      instruction:
        'Use the Firebase client SDK (RecaptchaVerifier + signInWithPhoneNumber) to send the code, then submit the resulting ID token to confirm.',
    };
  }

  /**
   * Verify a Firebase ID token and extract the provider-asserted phone number.
   * firebase-admin verifies the signature, audience and expiry; the
   * phone_number claim therefore cannot be forged by the client.
   */
  async confirm({ idToken }) {
    // The provider verifies the token signature; it does not mint it.
    const { getAuth } = require('firebase-admin/auth');
    const { getFirebaseApp } = require('../config/firebase');
    const app = getFirebaseApp && getFirebaseApp();
    if (!app) {
      throw httpError(
        'Mobile verification provider is unavailable on this deployment.',
        503,
        'REQUIRES_CONFIGURATION',
        { reason: 'Firebase Admin SDK is not initialised.' }
      );
    }
    if (!idToken || typeof idToken !== 'string') {
      throw httpError(
        'A verification token is required.',
        400,
        'INVALID_VERIFICATION'
      );
    }

    let decoded;
    try {
      // Signature, audience and expiry are all validated by the Admin SDK, so
      // the phone_number claim below cannot be forged by the client.
      decoded = await getAuth(app).verifyIdToken(idToken);
    } catch (err) {
      logger.debug(`Phone verification token rejected: ${err.message}`);
      throw httpError(
        'That verification could not be confirmed. It may have expired — please try again.',
        400,
        'INVALID_VERIFICATION'
      );
    }

    // Guard against a token that is valid but not a phone-auth token (for
    // example a leftover email/password session token).
    if (!decoded.firebase || !decoded.firebase.sign_in_provider) {
      throw httpError(
        'That verification token is not a phone verification.',
        400,
        'INVALID_VERIFICATION'
      );
    }
    if (!String(decoded.firebase.sign_in_provider).startsWith('phone')) {
      throw httpError(
        'That verification token is not a phone verification.',
        400,
        'INVALID_VERIFICATION'
      );
    }

    const phone = normalizePhone(decoded.phone_number);
    if (!phone) {
      throw httpError(
        'The provider did not return a usable phone number.',
        400,
        'INVALID_VERIFICATION'
      );
    }

    return { verified: true, uid: decoded.uid || null, phone };
  }
}

class PhoneVerificationService {
  constructor() {
    this.providers = new Map();
    const firebase = new FirebasePhoneProvider();
    this.providers.set(firebase.name, firebase);
    this.defaultProvider = firebase;
  }

  /** The provider currently selected, if it is usable right now. */
  activeProvider() {
    const { configured } = this.defaultProvider.isConfigured();
    return configured ? this.defaultProvider : null;
  }

  /**
   * Public, non-sensitive description of mobile verification support. Safe for
   * an unauthenticated landing page to render: it reveals no configuration
   * secrets, only whether a user could actually complete verification.
   */
  describe() {
    const provider = this.defaultProvider;
    const { configured, reason } = provider.isConfigured();
    if (!configured) {
      return {
        provider: PHONE_VERIFICATION_PROVIDERS.NONE,
        configured: false,
        status: PHONE_VERIFICATION_STATUSES.REQUIRES_CONFIGURATION,
        reason,
      };
    }
    return {
      provider: provider.name,
      configured: true,
      status: PHONE_VERIFICATION_STATUSES.NOT_STARTED,
      reason: null,
    };
  }

  /**
   * Begin verification. Returns the provider handoff, or throws 503
   * REQUIRES_CONFIGURATION. Never returns a code.
   */
  start(phone) {
    const normalized = normalizePhone(phone);
    if (!normalized) {
      throw httpError('Enter a valid mobile number to verify.', 400, 'INVALID_PHONE');
    }
    const provider = this.activeProvider();
    if (!provider) {
      const { reason } = this.describe();
      throw httpError(
        reason,
        503,
        'REQUIRES_CONFIGURATION',
        { status: PHONE_VERIFICATION_STATUSES.REQUIRES_CONFIGURATION }
      );
    }
    return { phone: normalized, ...provider.start() };
  }

  /**
   * Complete verification. `expectedPhone` is the number on the authenticated
   * woman's own profile; the provider-asserted number must match it, so a user
   * cannot verify an arbitrary number.
   */
  async confirm({ idToken, expectedPhone }) {
    const provider = this.activeProvider();
    if (!provider) {
      const { reason } = this.describe();
      throw httpError(
        reason,
        503,
        'REQUIRES_CONFIGURATION',
        { status: PHONE_VERIFICATION_STATUSES.REQUIRES_CONFIGURATION }
      );
    }

    const expected = normalizePhone(expectedPhone);
    if (!expected) {
      throw httpError(
        'No mobile number is saved on your safety profile yet.',
        400,
        'INVALID_PHONE'
      );
    }

    const result = await provider.confirm({ idToken });
    if (result.phone !== expected) {
      throw httpError(
        'The verified number does not match the mobile number on your safety profile.',
        400,
        'PHONE_MISMATCH'
      );
    }

    return { ...result, provider: provider.name };
  }
}

module.exports = new PhoneVerificationService();
module.exports.PhoneVerificationService = PhoneVerificationService;
module.exports.normalizePhone = normalizePhone;
