const SafetyProfile = require('../models/SafetyProfile');
const User = require('../models/User');
const EmergencyContact = require('../models/EmergencyContact');
const SafeJourney = require('../models/SafeJourney');
const EmergencyEvent = require('../models/EmergencyEvent');
const emergencyService = require('./emergency.service');
const phoneVerificationService = require('./phoneVerification.service');
const { getOfficialContacts } = require('../config/safetyContacts');
const auditService = require('./audit.service');
const {
  ROLES,
  SECURITY_EVENTS,
  SEVERITY,
  WOMEN_ONBOARDING_STEPS,
  WOMEN_ONBOARDING_STEP_ORDER,
  WOMEN_ONBOARDING_STEP_LABELS,
  PHONE_VERIFICATION_STATUSES,
  PHONE_VERIFICATION_PROVIDERS,
  SAFETY_CONTACT_RELATIONSHIPS,
  HOME_ADDRESS_LINE_MAX,
  SAFETY_STATUS_PRESENTATION,
  SAFE_JOURNEY_STATUSES,
  SAFE_JOURNEY_VEHICLE_OPTIONS,
} = require('../utils/constants');
const { normalizePhone } = phoneVerificationService;
const logger = require('../utils/logger');

/**
 * Women Safety first-time registration and profile service (Part 1).
 *
 * This module is ADDITIVE. It introduces no new role, no new emergency status,
 * no new workflow and no new case lifecycle. It adds the private on-boarding
 * surface a brand-new woman needs, and reuses the EXISTING
 * EmergencyContact / SafeJourney / EmergencyEvent stores for everything real.
 *
 * SECURITY CONTRACT:
 *   - The acting user is ALWAYS `req.user`, produced by the authenticate
 *     middleware from a verified token. `userId` is never read from the body,
 *     query or params, so there is no client-controlled identity to tamper with.
 *   - Only WOMEN_USER may use this module. Another woman, a safety responder,
 *     an auditor and even SUPER_ADMIN are all refused: the home address,
 *     mobile number and emergency contacts of a survivor are not exposed to
 *     unrelated roles through this surface.
 *   - Emergency contacts are created through the existing emergencyService, so
 *     the single-primary rule, phone normalisation and EMERGENCY_CONTACTS_MANAGE
 *     permission check are reused rather than reimplemented.
 *   - Every read and write is audited.
 */

const httpError = (message, statusCode, code) =>
  Object.assign(new Error(message), { statusCode, code });

/** Journey states that mean "we are still watching a trip". */
const MONITORED_JOURNEY_STATUSES = [
  SAFE_JOURNEY_STATUSES.ACTIVE,
  SAFE_JOURNEY_STATUSES.ON_TRACK,
  SAFE_JOURNEY_STATUSES.CHECKED_IN,
];

/** Journey states that mean "something needs the woman's attention". */
const ATTENTION_JOURNEY_STATUSES = [
  SAFE_JOURNEY_STATUSES.DELAYED,
  SAFE_JOURNEY_STATUSES.MISSED_CHECK_IN,
  SAFE_JOURNEY_STATUSES.USER_FEELS_UNSAFE,
];

class SafetyProfileService {
  /* ------------------------------------------------------------------ *
   *  Access control
   * ------------------------------------------------------------------ */

  /**
   * Hard gate for the whole module. Deliberately stricter than `hasPermission`:
   * a Women's Safety profile is the most sensitive record in the platform, so
   * it is owner-only with no administrative override on this surface.
   */
  _assertOwner(user) {
    if (!user || !user.id) {
      throw httpError('Authentication required.', 401, 'UNAUTHENTICATED');
    }
    if (String(user.role) !== ROLES.WOMEN_USER) {
      auditService.logNoWait(
        SECURITY_EVENTS.UNAUTHORIZED_SAFETY_PROFILE_ATTEMPT,
        user.id,
        'SafetyProfile',
        null,
        { role: user.role, path: 'women-safety-profile' },
        null,
        { severity: SEVERITY.HIGH }
      );
      throw httpError(
        'Women Safety profile information is available only to the account owner.',
        403,
        'FORBIDDEN'
      );
    }
  }

  /**
   * Load the caller's profile, creating it on first use so a woman who
   * registered before this feature existed is not locked out.
   * `userId` always comes from the authenticated token.
   */
  async getOrCreateProfile(user) {
    this._assertOwner(user);
    const existing = await SafetyProfile.findOne({ userId: user.id });
    if (existing) return existing;
    // Tolerate a concurrent first request from the same user.
    try {
      return await SafetyProfile.create({ userId: user.id });
    } catch (err) {
      const raced = await SafetyProfile.findOne({ userId: user.id });
      if (raced) return raced;
      throw err;
    }
  }

  /**
   * The own-profile read. There is intentionally no "get by id" method: the
   * only accepted identity is the token.
   */
  async getMyProfile(user, req) {
    const profile = await this.getOrCreateProfile(user);
    const account = await User.findById(user.id).lean();
    await auditService.log(
      SECURITY_EVENTS.SAFETY_PROFILE_VIEWED,
      user.id,
      'SafetyProfile',
      profile._id,
      { self: true },
      req
    );
    return this._serialize(profile, account);
  }

  _serialize(profile, account) {
    return {
      // Name / email / phone live on the User document, not duplicated here.
      // The mobile number is returned to its owner only — never to a responder
      // through this endpoint.
      fullName: account?.name || null,
      email: account?.email || null,
      mobile: account?.phone || null,
      ...profile.toSafetyProfileObject(),
    };
  }

  /* ------------------------------------------------------------------ *
   *  Profile fields
   * ------------------------------------------------------------------ */

  /**
   * Update the own profile from an explicit whitelist. Any key not listed here
   * is ignored, so a client cannot set onboardingStep, phoneVerification,
   * userId or any future field by adding it to the request body.
   */
  async   updateMyProfile(data, user, req) {
    const profile = await this.getOrCreateProfile(user);

    const homeAddress = data.homeAddress ? this._cleanHomeAddress(data.homeAddress) : undefined;
    if (homeAddress !== undefined) profile.homeAddress = homeAddress;
    if (data.profilePhotoUrl !== undefined) {
      profile.profilePhotoUrl = data.profilePhotoUrl
        ? String(data.profilePhotoUrl).trim().slice(0, 2000)
        : null;
    }
    // The mobile number itself is an account credential: it is updated through
    // the existing authenticated /auth/profile endpoint, not from here, so the
    // women-safety surface cannot be used to change a sign-in identifier.
    if (data.mobile !== undefined) {
      throw httpError(
        'Update your mobile number from Account settings.',
        400,
        'MOBILE_NOT_EDITABLE_HERE'
      );
    }

    await profile.save();
    await auditService.log(
      SECURITY_EVENTS.SAFETY_PROFILE_UPDATED,
      user.id,
      'SafetyProfile',
      profile._id,
      { fields: [homeAddress !== undefined && 'homeAddress', data.profilePhotoUrl !== undefined && 'profilePhotoUrl'].filter(Boolean) },
      req
    );

    const account = await User.findById(user.id).lean();
    return this._serialize(profile, account);
  }

  _cleanHomeAddress(input) {
    const addressLine = String(input.addressLine || '').trim();
    if (!addressLine || addressLine.length > HOME_ADDRESS_LINE_MAX) {
      // The two failures need different messages: a 2000-character paste is not
      // an "invalid" address, and telling her to "enter a valid home address"
      // just makes her retype a perfectly good address.
      throw httpError(
        addressLine
          ? `Home address must be ${HOME_ADDRESS_LINE_MAX} characters or fewer.`
          : 'Enter a valid home address.',
        400,
        addressLine ? 'ADDRESS_TOO_LONG' : 'INVALID_ADDRESS'
      );
    }
    const optional = (v, max) => {
      const s = String(v || '').trim();
      return s ? s.slice(0, max) : undefined;
    };
    return {
      addressLine,
      city: optional(input.city, 100),
      state: optional(input.state, 100),
      postalCode: optional(input.postalCode, 20),
      country: optional(input.country, 100) || 'India',
    };
  }

  /* ------------------------------------------------------------------ *
   *  Onboarding progress
   * ------------------------------------------------------------------ */

  _stepIndex(step) {
    const idx = WOMEN_ONBOARDING_STEP_ORDER.indexOf(step);
    return idx === -1 ? 0 : idx;
  }

  /**
   * Recompute onboarding progress from what actually exists, rather than
   * trusting a client-provided step. Returns the progress the API reports.
   */
  async _progress(user) {
    const profile = await this.getOrCreateProfile(user);
    const [contactCount, primaryContact] = await Promise.all([
      EmergencyContact.countDocuments({ userId: user.id }),
      EmergencyContact.findOne({ userId: user.id, isPrimary: true }).lean(),
    ]);

    const accountDone = true; // the token itself proves the account exists
    const profileDone = Boolean(profile.homeAddress && profile.homeAddress.addressLine);
    const contactDone = Boolean(primaryContact);

    // `derived` is the furthest step whose prerequisites are genuinely met.
    // It can only ever be >= the stored step, never less, so a stored value can
    // never fabricate progress the data does not support.
    let derived = WOMEN_ONBOARDING_STEPS.ACCOUNT;
    if (profileDone) derived = WOMEN_ONBOARDING_STEPS.SAFETY_PROFILE;
    if (contactDone) derived = WOMEN_ONBOARDING_STEPS.EMERGENCY_CONTACT;
    if (profileDone && contactDone) derived = WOMEN_ONBOARDING_STEPS.READY;

    // What she has actually finished, per step.
    //
    // `derived` answers "how far did she get?", which is what the skip-ahead
    // guard needs. It is NOT the same question as "what does she do next?" —
    // confusing the two is what left the Safety Profile screen stuck: saving a
    // valid home address moved `derived` to SAFETY_PROFILE, and reporting that
    // value back as `currentStep` told the UI the profile step was still
    // CURRENT. So she pressed "Save and continue", the save succeeded, and the
    // very same form came back — which looks exactly like a button that does
    // nothing.
    const completeByStep = {
      [WOMEN_ONBOARDING_STEPS.ACCOUNT]: accountDone,
      [WOMEN_ONBOARDING_STEPS.SAFETY_PROFILE]: profileDone,
      [WOMEN_ONBOARDING_STEPS.EMERGENCY_CONTACT]: contactDone,
      [WOMEN_ONBOARDING_STEPS.READY]: profileDone && contactDone,
    };
    const allComplete = Object.values(completeByStep).every(Boolean);

    // The first step she still owes. Once everything is done there is nothing
    // left to ask for, so READY stands in as the resting place.
    const nextStep =
      WOMEN_ONBOARDING_STEP_ORDER.find((step) => !completeByStep[step]) ||
      WOMEN_ONBOARDING_STEPS.READY;

    return {
      profile,
      contactCount,
      accountDone,
      profileDone,
      contactDone,
      derivedStep: derived,
      completeByStep,
      allComplete,
      nextStep,
    };
  }

  /**
   * Progress report for the 4-step indicator. Each step carries its label and
   * whether it is complete, so the frontend never hardcodes the order.
   */
  async getOnboardingStatus(user) {
    const {
      profile,
      contactCount,
      allComplete,
      completeByStep,
      derivedStep,
      nextStep,
    } = await this._progress(user);
    return {
      // The step she is ON, i.e. the next one she still has to finish.
      currentStep: nextStep,
      // The furthest step her data actually reaches. Kept in the response so a
      // client can never be talked into treating this as "current".
      furthestReachedStep: derivedStep,
      completed: allComplete,
      emergencyContactCount: contactCount,
      phoneVerification: profile.toSafetyProfileObject().phoneVerification,
      steps: WOMEN_ONBOARDING_STEP_ORDER.map((step) => ({
        step,
        label: WOMEN_ONBOARDING_STEP_LABELS[step],
        state:
          allComplete || completeByStep[step]
            ? 'COMPLETE'
            : step === nextStep
              ? 'CURRENT'
              : 'UPCOMING',
      })),
    };
  }

  /**
   * Complete one onboarding step.
   *
   * Steps cannot be skipped: the server checks the prerequisite data exists
   * before advancing, so posting `{ step: 'READY' }` on a fresh account is a
   * no-op rather than a way to jump the queue.
   */
  async completeStep(step, data, user, req) {
    const { profile, derivedStep } = await this._progress(user);
    const requestedIndex = this._stepIndex(step);
    const currentIndex = this._stepIndex(derivedStep);

    if (requestedIndex > currentIndex + 1) {
      throw httpError(
        'Please complete the earlier step first.',
        400,
        'STEP_OUT_OF_ORDER'
      );
    }

    // SAFETY_PROFILE — the address is written through the whitelisted updater.
    if (step === WOMEN_ONBOARDING_STEPS.SAFETY_PROFILE) {
      if (data && data.homeAddress) await this.updateMyProfile({ homeAddress: data.homeAddress }, user, req);
    }

    if (step === WOMEN_ONBOARDING_STEPS.EMERGENCY_CONTACT) {
      await this.addRegistrationContacts(data || {}, user, req);
    }

    // Re-derive from real data. A step that did not actually change anything
    // (for example READY with no contact saved) is reported as not complete.
    const after = await this._progress(user);
    const afterIndex = this._stepIndex(after.derivedStep);
    if (afterIndex < requestedIndex) {
      throw httpError(
        'Some required details are still missing.',
        400,
        'STEP_INCOMPLETE'
      );
    }

    if (afterIndex > currentIndex) {
      // Persist the furthest genuinely-reached step so the stored record
      // matches the data, and a reload resumes where the woman left off.
      if (profile.onboardingStep !== after.derivedStep) {
        profile.onboardingStep = after.derivedStep;
      }
      await auditService.log(
        SECURITY_EVENTS.SAFETY_ONBOARDING_STEP_COMPLETED,
        user.id,
        'SafetyProfile',
        profile._id,
        { step, previous: derivedStep, current: after.derivedStep },
        req
      );
    }

    const status = await this.getOnboardingStatus(user);
    // The stored field records the furthest step her DATA reaches, which is
    // what makes a reload resume in the right place. `status.currentStep` is
    // the next step she still owes, which is a different value by design and
    // must not be written here.
    if (profile.onboardingStep !== after.derivedStep) {
      profile.onboardingStep = after.derivedStep;
    }
    if (status.completed && !profile.onboardingCompletedAt) {
      profile.onboardingCompletedAt = new Date();
      await auditService.log(
        SECURITY_EVENTS.SAFETY_ONBOARDING_COMPLETED,
        user.id,
        'SafetyProfile',
        profile._id,
        { emergencyContactCount: status.emergencyContactCount },
        req
      );
    }
    await profile.save();
    return status;
  }

  /* ------------------------------------------------------------------ *
   *  Registration contacts (primary + optional guardian)
   * ------------------------------------------------------------------ */

  /**
   * Create the primary emergency contact and, optionally, one guardian/family
   * contact during registration.
   *
   * Both are written to the EXISTING EmergencyContact collection via
   * emergencyService.createContact, which enforces the single-primary rule,
   * normalises the phone number, checks EMERGENCY_CONTACTS_MANAGE and audits
   * the change. This method adds no second contact store and no notification
   * behaviour: contacts are stored for authorised safety functionality and are
   * never called or messaged automatically.
   */
  async addRegistrationContacts(input, user, req) {
    const relationships = new Set(Object.values(SAFETY_CONTACT_RELATIONSHIPS));

    const primary = input.primary || {};
    if (!String(primary.name || '').trim() || !normalizePhone(primary.phone)) {
      throw httpError(
        'An emergency contact name and mobile number are required.',
        400,
        'CONTACT_REQUIRED'
      );
    }

    const cleanRelationship = (value) => {
      const rel = String(value || '').trim().slice(0, 100);
      if (!rel) return 'Other';
      return relationships.has(rel) ? rel : 'Other';
    };

    // The primary is always the primary, whatever the client asked for.
    //
    // Onboarding is retryable, so this is an UPSERT and not a blind create:
    // re-submitting the step (double click, flaky network, refresh, a client
    // that replays the request) updates her existing primary in place instead
    // of demoting the old one and inserting a second record. Same contact
    // count, same contactId, no duplicates.
    const primaryFields = {
      name: String(primary.name).trim(),
      phone: primary.phone,
      relationship: cleanRelationship(primary.relationship),
      isPrimary: true,
      consentToShareInEmergency: Boolean(input.consentToShareInEmergency),
    };
    const existingPrimary = await EmergencyContact.findOne({
      userId: user.id,
      isPrimary: true,
    });
    const savedPrimary = existingPrimary
      ? await emergencyService.updateContact(existingPrimary.contactId, primaryFields, user, req)
      : await emergencyService.createContact(primaryFields, user, req);

    let guardian = null;
    const g = input.guardian;
    if (g && (String(g.name || '').trim() || g.phone)) {
      if (!String(g.name || '').trim() || !normalizePhone(g.phone)) {
        throw httpError(
          'A guardian contact needs both a name and a mobile number.',
          400,
          'CONTACT_REQUIRED'
        );
      }
      const guardianFields = {
        name: String(g.name).trim(),
        phone: g.phone,
        relationship: cleanRelationship(g.relationship),
        isPrimary: false,
        consentToShareInEmergency: Boolean(input.consentToShareInEmergency),
      };
      // Same retry-safety rule as the primary: match on the normalised number
      // so a replay updates that guardian rather than adding another one.
      const existingGuardian = await EmergencyContact.findOne({
        userId: user.id,
        isPrimary: false,
        phone: normalizePhone(g.phone),
      });
      guardian = existingGuardian
        ? await emergencyService.updateContact(existingGuardian.contactId, guardianFields, user, req)
        : await emergencyService.createContact(guardianFields, user, req);
    }

    return {
      primary: true,
      primaryContactId: savedPrimary.contactId || null,
      guardianCreated: Boolean(guardian),
      guardianContactId: guardian ? guardian.contactId : null,
    };
  }

  /* ------------------------------------------------------------------ *
   *  Official external contacts
   * ------------------------------------------------------------------ */

  /**
   * The official police/emergency number and Women Safety Officer contact, as
   * an operator actually configured them.
   *
   * Returns "not configured" rather than a default, a guess or a plausible
   * regional number, because she may dial what this screen shows. It never
   * returns a responder user, a responder phone number or a responder list, so
   * no internal employee directory is reachable from the personal safety
   * service. See src/config/safetyContacts.js for the full reasoning.
   */
  getOfficialContacts(user) {
    this._assertOwner(user);
    return getOfficialContacts(logger);
  }

  /* ------------------------------------------------------------------ *
   *  My Movement — her own location, during a journey, and only then
   * ------------------------------------------------------------------ */

  /**
   * Her own movement, minimized to what the "My Movement" screen needs.
   *
   * Privacy properties, all of them deliberate:
   *
   *   - OWNER ONLY. Scoped by `userId: user.id` taken from the token. There is
   *     no userId parameter, so there is nothing for a client to tamper with
   *     and no way to ask for another woman's movement.
   *   - ONLY DURING AN ACTIVE JOURNEY. With no journey running, the response is
   *     `sharing: false` and carries no position at all. Location is not
   *     collected merely because she has an account.
   *   - ONE POSITION, NOT A TRACK. Only the single most recent check-in is
   *     returned. The raw check-in history stays on the journey record and is
   *     not exposed as an unrestricted movement history.
   *   - NO PLATFORM FEED. No other woman, no responder queue, no aggregate.
   *     This is a strictly single-subject read.
   *   - HONEST FRESHNESS. `lastKnownAt` is the real timestamp of the last
   *     check-in she actually made, plus how old it is. It is never presented
   *     as a live position, and `isLive` is false unless a check-in happened
   *     within the service's own freshness window.
   */
  async getMyMovement(user, req) {
    this._assertOwner(user);

    const journey = await SafeJourney.findOne({ userId: user.id })
      .sort({ startedAt: -1 })
      .lean();

    if (!journey) {
      return {
        hasActiveJourney: false,
        sharing: false,
        journey: null,
        currentLocation: null,
        message:
          'You have no journey running, so DETECTRA is not sharing your location. Start a Safe Journey to turn sharing on for that trip.',
      };
    }

    const checkIns = Array.isArray(journey.checkIns) ? journey.checkIns : [];
    const lastCheckIn = checkIns.length ? checkIns[checkIns.length - 1] : null;
    const lastKnownAt = lastCheckIn && lastCheckIn.at ? new Date(lastCheckIn.at) : null;
    const ageMs = lastKnownAt ? Date.now() - lastKnownAt.getTime() : null;
    const freshnessWindowMs = 15 * 60 * 1000;

    // Sharing is on only while a journey is genuinely in progress. A concluded
    // or no-longer-tracked journey (completed, aborted, expired, missed check-in)
    // has already had its next check-in cleared by the service, and this screen
    // must stop claiming it is sharing.
    const sharing = ![
      SAFE_JOURNEY_STATUSES.COMPLETED,
      SAFE_JOURNEY_STATUSES.ABORTED,
      SAFE_JOURNEY_STATUSES.EXPIRED,
      SAFE_JOURNEY_STATUSES.MISSED_CHECK_IN,
    ].includes(journey.status);

    // A concluded journey is still a real, already-closed trip: keep its status
    // and destination on screen (she needs to see that a journey ended and is
    // not overdue any more) but never present its last coordinates as a current
    // position. A position shown next to a completed trip is a location the
    // user never asked to keep seeing.
    const currentLocation =
      sharing && lastCheckIn
        ? {
            lat: lastCheckIn.lat,
            lng: lastCheckIn.lng,
            accuracy: lastCheckIn.accuracy === undefined ? null : lastCheckIn.accuracy,
            recordedAt: lastKnownAt,
            ageMinutes: ageMs === null ? null : Math.max(0, Math.round(ageMs / 60000)),
            // This is the freshness of her own most recent check-in. It is not
            // continuous live tracking (there is none), so the field is named
            // for exactly what it measures and clients must not read it as a
            // live GPS feed.
            isFresh: ageMs !== null && ageMs <= freshnessWindowMs,
            method: lastCheckIn.method || null,
          }
        : null;

    return {
      hasActiveJourney: sharing,
      sharing,
      journey: {
        journeyId: journey.journeyId,
        status: journey.status,
        source: journey.source ? { address: journey.source.address || null, mode: journey.source.mode || null } : null,
        destination: journey.destination || null,
        vehicleType: journey.vehicleType || null,
        vehicleLabel: vehicleLabelFor(journey.vehicleType),
        vehicleNumber: journey.vehicleNumber || null,
        startedAt: journey.startedAt || null,
        expectedArrivalAt: journey.expectedArrivalAt || null,
        nextCheckInAt: journey.nextCheckInAt || null,
        locationMode: journey.locationMode || (journey.source && journey.source.mode) || null,
        isConcluded: !sharing,
      },
      currentLocation,
      // Stated when there is nothing to show, instead of leaving a blank card.
      message: currentLocation
        ? null
        : sharing
          ? 'No location has been shared for this journey yet. Your location is only shared when you check in.'
          : 'This journey has ended, so DETECTRA is no longer sharing your location.',
    };
  }

  /* ------------------------------------------------------------------ *
   *  Mobile verification
   *  ------------------------------------------------------------------ */

  /**
   * What the registration screen needs in order to be honest about mobile
   * verification. Returns REQUIRES_CONFIGURATION when no provider is wired up.
   */
  getPhoneVerificationSupport() {
    return phoneVerificationService.describe();
  }

  /**
   * Begin verification for the caller's own number. The number is taken from
   * the authenticated user's own record, never from the request body, so a
   * client cannot start verification for somebody else's number.
   */
  async startPhoneVerification(user, req) {
    const profile = await this.getOrCreateProfile(user);
    const account = await User.findById(user.id).lean();
    const phone = account?.phone;
    if (!phone) {
      throw httpError('No mobile number is saved on your account yet.', 400, 'INVALID_PHONE');
    }

    try {
      const handoff = phoneVerificationService.start(phone);
      profile.phoneVerification.status = PHONE_VERIFICATION_STATUSES.PENDING;
      profile.phoneVerification.provider = handoff.provider;
      profile.phoneVerification.requestedAt = new Date();
      profile.phoneVerification.lastError = null;
      profile.markModified('phoneVerification');
      await profile.save();

      await auditService.log(
        SECURITY_EVENTS.PHONE_VERIFICATION_REQUESTED,
        user.id,
        'SafetyProfile',
        profile._id,
        { provider: handoff.provider },
        req
      );
      return {
        status: profile.phoneVerification.status,
        provider: handoff.provider,
        transport: handoff.transport,
        instruction: handoff.instruction,
        // The number is echoed for display only; no code is ever returned.
        phone: handoff.phone,
      };
    } catch (error) {
      // Not configured / bad number: record the honest state on the profile so
      // the UI can show it, then surface the real reason.
      profile.phoneVerification.status =
        error.code === 'REQUIRES_CONFIGURATION'
          ? PHONE_VERIFICATION_STATUSES.REQUIRES_CONFIGURATION
          : PHONE_VERIFICATION_STATUSES.FAILED;
      profile.phoneVerification.provider = PHONE_VERIFICATION_PROVIDERS.NONE;
      profile.phoneVerification.lastError = String(error.message).slice(0, 300);
      profile.phoneVerification.attempts = (profile.phoneVerification.attempts || 0) + 1;
      profile.markModified('phoneVerification');
      await profile.save();

      await auditService.log(
        SECURITY_EVENTS.PHONE_VERIFICATION_FAILED,
        user.id,
        'SafetyProfile',
        profile._id,
        { code: error.code || 'UNKNOWN' },
        req
      );
      throw error;
    }
  }

  /**
   * Complete verification from a provider-signed token.
   *
   * `idToken` is the only accepted proof. There is no code parameter and no
   * client-declared phone number: the verified `phone_number` comes from
   * Firebase and is compared against the caller's own saved number.
   */
  async confirmPhoneVerification({ idToken }, user, req) {
    const profile = await this.getOrCreateProfile(user);
    const account = await User.findById(user.id).lean();

    try {
      const result = await phoneVerificationService.confirm({
        idToken,
        expectedPhone: account?.phone,
      });

      profile.phoneVerification.status = PHONE_VERIFICATION_STATUSES.VERIFIED;
      profile.phoneVerification.provider = result.provider;
      profile.phoneVerification.verifiedAt = new Date();
      profile.phoneVerification.lastError = null;
      profile.markModified('phoneVerification');
      await profile.save();

      await auditService.log(
        SECURITY_EVENTS.PHONE_VERIFICATION_COMPLETED,
        user.id,
        'SafetyProfile',
        profile._id,
        { provider: result.provider },
        req
      );

      return {
        status: profile.phoneVerification.status,
        provider: result.provider,
        verifiedAt: profile.phoneVerification.verifiedAt,
      };
    } catch (error) {
      // FAILED is recorded, VERIFIED never is.
      profile.phoneVerification.status =
        error.code === 'REQUIRES_CONFIGURATION'
          ? PHONE_VERIFICATION_STATUSES.REQUIRES_CONFIGURATION
          : PHONE_VERIFICATION_STATUSES.FAILED;
      profile.phoneVerification.lastError = String(error.message).slice(0, 300);
      profile.phoneVerification.attempts = (profile.phoneVerification.attempts || 0) + 1;
      profile.markModified('phoneVerification');
      await profile.save();

      await auditService.log(
        SECURITY_EVENTS.PHONE_VERIFICATION_FAILED,
        user.id,
        'SafetyProfile',
        profile._id,
        { code: error.code || 'UNKNOWN' },
        req
      );
      throw error;
    }
  }

  /* ------------------------------------------------------------------ *
   *  Safety status
   * ------------------------------------------------------------------ */


  /**
   * Derive the single status the woman sees on her home screen.
   *
   * This is a PRESENTATION mapping over states that already exist in the
   * database — SafeJourney.status and EmergencyEvent.status. No new status is
   * stored anywhere, and the raw underlying states are returned alongside the
   * headline so the UI can never drift from the truth.
   *
   * Precedence (most urgent first):
   *   active emergency event            -> SOS_ACTIVE
   *   journey needing attention         -> ATTENTION
   *   journey being monitored           -> JOURNEY_ACTIVE
   *   otherwise                         -> SAFE
   */
  async getSafetyStatus(user, req) {
    this._assertOwner(user);


    const [events, journeys] = await Promise.all([
      EmergencyEvent.find({ reportedBy: user.id })
        .select('eventId type status priority timerExpiresAt triggeredAt createdAt')
        .sort({ createdAt: -1 })
        .limit(25)
        .lean(),
      SafeJourney.find({ userId: user.id })
        // `source` and `vehicleType` are read by her own home screen to show the
        // journey she is actually in. Both are her own data, returned only after
        // _assertOwner, and neither is a location ping of any other person.
        .select('journeyId status source destination destinationLocation vehicleType vehicleNumber expectedArrivalAt delayedAt nextCheckInAt lastCheckInAt startedAt completedAt')
        .sort({ startedAt: -1 })
        .limit(25)
        .lean(),
    ]);

    const activeEvent = events.find((e) =>
      ['TRIGGERED', 'CONFIRMED', 'ACKNOWLEDGED', 'RESPONDING', 'ESCALATED'].includes(e.status)
    );

    // A journey needs her attention when its own state says so, OR when it is
    // simply past its expected arrival.
    //
    // The lateness half used to be missing here. The headline read only
    // `journey.status`, and a journey whose expected arrival has passed while
    // its status is still ACTIVE (no sweep has flipped it to DELAYED yet) was
    // therefore announced as the calm "JOURNEY_ACTIVE" state — while
    // GET /safe-journeys, which derives the attention tier from the clock, was
    // already telling her the same journey was overdue. Two screens disagreed
    // about whether she was late.
    //
    // The lateness rule is now asked of emergencyService, which is the single
    // implementation, so the home card and the journey list can never drift
    // apart again. This is ATTENTION ONLY: it never raises an emergency, opens
    // a case or contacts anyone.
    const needsAttention = (journey) => {
      if (!journey) return false;
      if (ATTENTION_JOURNEY_STATUSES.includes(journey.status)) return true;
      const attention = emergencyService.describeJourneyAttention(journey);
      return Boolean(attention && attention.isOverdue);
    };

    const attentionJourney = journeys.find(needsAttention);
    const monitoredJourney =
      journeys.find((j) => MONITORED_JOURNEY_STATUSES.includes(j.status)) || attentionJourney || null;

    let status = 'SAFE';
    if (activeEvent) status = 'SOS_ACTIVE';
    else if (attentionJourney) status = 'ATTENTION';
    else if (monitoredJourney) status = 'JOURNEY_ACTIVE';

    const presentation = SAFETY_STATUS_PRESENTATION[status];

    return {
      status,
      ...presentation,
      // The real backend states behind the headline, so the UI is never
      // showing a status the data does not support.
      source: {
        activeEvent: activeEvent
          ? {
              eventId: activeEvent.eventId,
              type: activeEvent.type,
              status: activeEvent.status,
              priority: activeEvent.priority,
            }
          : null,
        activeJourney: monitoredJourney
          ? {
              journeyId: monitoredJourney.journeyId,
              status: monitoredJourney.status,
              // Free-text places, exactly as she typed or as the device
              // resolved them. Nothing here is reverse-geocoded or guessed.
              source: monitoredJourney.source
                ? {
                    address: monitoredJourney.source.address || null,
                    mode: monitoredJourney.source.mode || null,
                  }
                : null,
              destination: monitoredJourney.destination || null,
              destinationLocation: monitoredJourney.destinationLocation
                ? { address: monitoredJourney.destinationLocation.address || null }
                : null,
              vehicleType: monitoredJourney.vehicleType || null,
              // The human label is resolved from the same server-owned option
              // list the start-journey form is given, so the home screen says
              // "Own car" rather than PRIVATE_CAR and the two screens cannot
              // disagree about the same enum.
              vehicleLabel: vehicleLabelFor(monitoredJourney.vehicleType),
              vehicleNumber: monitoredJourney.vehicleNumber || null,
              expectedArrivalAt: monitoredJourney.expectedArrivalAt || null,
              nextCheckInAt: monitoredJourney.nextCheckInAt || null,
              // When she was last actually heard from, so the home screen can
              // state a fact instead of implying that tracking is live.
              lastCheckInAt: monitoredJourney.lastCheckInAt || null,
              // The same derived lateness the headline above was decided on, so
              // the card can render "Attention Required" from the same value
              // rather than recomputing it and possibly disagreeing.
              isOverdue: attentionJourney
                ? Boolean(emergencyService.describeJourneyAttention(monitoredJourney).isOverdue)
                : false,
              overdueMinutes: attentionJourney
                ? emergencyService.describeJourneyAttention(monitoredJourney).overdueMinutes || 0
                : 0,
            }
          : null,
      },
    };
  }

  /* ------------------------------------------------------------------ *
   *  Registration hook
   * ------------------------------------------------------------------ */

  /**
   * Called from auth.service.register once a WOMEN_USER has been created, so a
   * brand-new account already has a profile row and the onboarding indicator
   * starts at step 1 instead of erroring.
   */
  async createForNewUser(userId) {
    try {
      const created = await SafetyProfile.create({
        userId,
        onboardingStep: WOMEN_ONBOARDING_STEPS.ACCOUNT,
      });
      await auditService.log(
        SECURITY_EVENTS.SAFETY_PROFILE_CREATED,
        userId,
        'SafetyProfile',
        created._id,
        { method: 'self_registration' },
        null
      );
      return created;
    } catch (error) {
      // Never fail a successful registration because of a profile row. The
      // profile is created lazily by getOrCreateProfile on first access.
      logger.warn(`SafetyProfile bootstrap skipped for user ${userId}: ${error.message}`);
      return null;
    }
  }
}

module.exports = new SafetyProfileService();
module.exports.SafetyProfileService = SafetyProfileService;

/** Human label for a vehicle type, or a neutral fallback for an unknown value. */
function vehicleLabelFor(vehicleType) {
  if (!vehicleType) return null;
  const found = SAFE_JOURNEY_VEHICLE_OPTIONS.find((o) => o.value === vehicleType);
  return found ? found.label : 'Something else';
}
