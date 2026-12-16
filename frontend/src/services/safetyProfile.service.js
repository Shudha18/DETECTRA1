import api from './api';

/**
 * Women Safety first-time registration + private profile.
 *
 * Every call here is owner-only on the server: the acting woman is derived from
 * the authenticated token, and the API accepts no userId. There is deliberately
 * no getById / updateById function, so the frontend cannot address another
 * woman's profile even by accident.
 */
const safetyProfileService = {
  /* ----------------------------- profile ------------------------------- */
  getMyProfile: () => api.get('/safety-profile'),

  /** Whitelisted on the server. Cannot set userId, role, onboardingStep or
   *  phoneVerification — those are ignored or rejected. */
  updateMyProfile: (data) => api.put('/safety-profile', data),

  /* --------------------------- on-boarding ----------------------------- */
  getOnboarding: () => api.get('/safety-profile/onboarding'),

  /**
   * Advance one step. `step` is one of ACCOUNT | SAFETY_PROFILE |
   * EMERGENCY_CONTACT | READY. The server refuses to skip ahead.
   */
  completeStep: (step, data = {}) => api.post('/safety-profile/onboarding/step', { step, ...data }),

  /* --------------------- mobile verification ---------------------------- */
  /** Tells the UI whether verification is available or REQUIRES_CONFIGURATION. */
  getPhoneVerificationSupport: () => api.get('/safety-profile/phone-verification'),

  /** Begins verification for the caller's OWN number. Never returns a code. */
  startPhoneVerification: () => api.post('/safety-profile/phone-verification/start'),

  /**
   * Completes verification with the provider-signed token obtained from the
   * Firebase client SDK. There is no `code` parameter anywhere in this flow.
   */
  confirmPhoneVerification: (idToken) => api.post('/safety-profile/phone-verification/confirm', { idToken }),

  /* -------------------------- safety status ---------------------------- */
  /** Derived server-side from real SafeJourney / EmergencyEvent states. */
  getSafetyStatus: () => api.get('/safety-profile/safety-status'),

  /* --------------------- official contacts (read only) ------------------ */
  /**
   * The DETECTRA-side contacts a woman can be told to call: the emergency
   * number and the Women Safety Officer, both read from server configuration.
   * When a deployment has not configured one, the server says so in words
   * instead of returning a placeholder number, and this client renders that
   * sentence rather than inventing a number of its own.
   */
  getOfficialContacts: () => api.get('/safety-profile/official-contacts'),

  /* ---------------------------- own movement ---------------------------- */
  /**
   * Whether DETECTRA is currently sharing HER location, and the one most recent
   * check-in while a journey is in progress. Not a movement history: the
   * server returns a single projected position, never the check-in trail, and
   * returns no position at all once a journey has ended.
   */
  getMyMovement: () => api.get('/safety-profile/my-movement'),
};

export default safetyProfileService;
