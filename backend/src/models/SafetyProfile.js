const mongoose = require('mongoose');
const {
  WOMEN_ONBOARDING_STEPS,
  PHONE_VERIFICATION_STATUSES,
  PHONE_VERIFICATION_PROVIDERS,
} = require('../utils/constants');

/**
 * Private Women Safety profile for a first-time WOMEN_USER.
 *
 * DESIGN RULES (do not weaken):
 *
 *  1. ONE profile per user (`userId` is unique). The profile is never listed,
 *     searched, exported or exposed to another woman, and never serialised into
 *     a journey summary or an escalation snapshot.
 *
 *  2. `userId` is ALWAYS derived server-side from the authenticated token. It is
 *     never read from the request body, query string or route parameter. Every
 *     read and write in safetyProfile.service queries on `req.user.id`.
 *
 *  3. This model stores ONLY data the safety service genuinely needs. It holds
 *     no identity document, no government id, no Aadhaar/PAN, no date of birth
 *     and no profile-document reference. Adding a field here does not make it
 *     self-writable: safetyProfile.service uses an explicit whitelist.
 *
 *  4. Mobile verification is recorded honestly. When no phone-auth provider is
 *     configured the status stays NOT_STARTED / REQUIRES_CONFIGURATION. It is
 *     NEVER set to VERIFIED without a provider-signed verification.
 *
 *  5. The guardian / family contact is NOT a new entity. It is stored in the
 *     existing EmergencyContact collection with a `relationship` value, exactly
 *     like the primary contact, so there is one contact store to protect.
 */

// Residential address. Kept structured rather than a single free-text blob so a
// deployment can hold only the parts it actually needs.
const HomeAddressSchema = new mongoose.Schema(
  {
    addressLine: { type: String, required: true, trim: true, maxlength: 300 },
    city: { type: String, trim: true, maxlength: 100 },
    state: { type: String, trim: true, maxlength: 100 },
    postalCode: { type: String, trim: true, maxlength: 20 },
    country: { type: String, trim: true, maxlength: 100, default: 'India' },
  },
  { _id: false }
);

// Mobile verification state, owned by the phoneVerification provider service.
// `providerRef` holds the provider's own uid (for Firebase this is the phone
// auth uid) so a later audit can prove which provider signed the verification.
const PhoneVerificationSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: Object.values(PHONE_VERIFICATION_STATUSES),
      default: PHONE_VERIFICATION_STATUSES.NOT_STARTED,
    },
    provider: {
      type: String,
      enum: Object.values(PHONE_VERIFICATION_PROVIDERS),
      default: PHONE_VERIFICATION_PROVIDERS.NONE,
    },
    requestedAt: { type: Date },
    verifiedAt: { type: Date },
    lastError: { type: String, trim: true, maxlength: 300 },
    attempts: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const SafetyProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },

    homeAddress: { type: HomeAddressSchema, default: null },

    // Optional profile photo. A data URL or an object-storage URL; the route
    // validates length only. No document upload is involved.
    profilePhotoUrl: { type: String, trim: true, maxlength: 2000 },

    phoneVerification: { type: PhoneVerificationSchema, default: () => ({}) },

    // Furthest onboarding step the user has completed. The server advances
    // this and refuses to let the client skip ahead past its prerequisites.
    onboardingStep: {
      type: String,
      enum: Object.values(WOMEN_ONBOARDING_STEPS),
      default: WOMEN_ONBOARDING_STEPS.ACCOUNT,
    },
    onboardingCompletedAt: { type: Date },
  },
  { timestamps: true }
);

SafetyProfileSchema.index({ userId: 1 }, { unique: true });
SafetyProfileSchema.index({ onboardingStep: 1 });

/**
 * Shape returned to the owning woman. Deliberately explicit: adding a field to
 * the schema does NOT automatically leak it to the client, and a field can
 * never be smuggled in through an unlisted key.
 */
SafetyProfileSchema.methods.toSafetyProfileObject = function toSafetyProfileObject() {
  // NOTE: `userId` is deliberately NOT part of this view.
  //
  // It is the owner (trivially true: a woman only ever sees her own row), but
  // exposing an internal identifier to the browser buys nothing — every read
  // is keyed on the verified token — and it invites client code that starts
  // treating an id as something it can send back. The API accepts no id at all.
  return {
    homeAddress: this.homeAddress || null,
    profilePhotoUrl: this.profilePhotoUrl || null,
    phoneVerification: {
      status: this.phoneVerification?.status || PHONE_VERIFICATION_STATUSES.NOT_STARTED,
      provider: this.phoneVerification?.provider || PHONE_VERIFICATION_PROVIDERS.NONE,
      requestedAt: this.phoneVerification?.requestedAt || null,
      verifiedAt: this.phoneVerification?.verifiedAt || null,
      lastError: this.phoneVerification?.lastError || null,
      attempts: this.phoneVerification?.attempts || 0,
    },
    onboardingStep: this.onboardingStep,
    onboardingCompletedAt: this.onboardingCompletedAt || null,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

module.exports = mongoose.model('SafetyProfile', SafetyProfileSchema);
