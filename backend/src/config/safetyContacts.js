/**
 * Official external contact channels for the personal safety service.
 *
 * WHAT THIS IS
 * A single, explicit place where an operator declares the real, official
 * numbers a woman can be shown. It reads only from the environment. It never
 * contains a default number, a fallback, a regional guess, or a "typical"
 * emergency number, because a safety app that prints a number nobody
 * configured is worse than one that admits it has none: she may actually dial
 * it.
 *
 * WHY IT EXISTS
 * The Women Safety dashboard must show emergency help. To do that honestly the
 * server has to be able to say "configured" or "not configured" and back it
 * with a value that a human deliberately supplied. When nothing is configured,
 * the response says so and the UI says "Emergency contact number is not
 * configured."
 *
 * WHAT THIS IS NOT
 * It is not a police dispatch integration. Setting a number here does not make
 * DETECTRA connected to anyone: no SMS is sent, no call is placed, no officer
 * is paged, and no external system is contacted. It is a display-only,
 * operator-declared number. `integration: 'NONE'` is reported so a client can
 * never imply that anything was dispatched.
 *
 * The internal SafetyEscalation POLICE record is a different thing entirely and
 * is explicitly NOT a police contact: it is an internal note that a responder
 * recorded, and it notifies nobody.
 *
 * Recognised environment variables (all optional):
 *   SAFETY_EMERGENCY_NUMBER        official police / emergency number
 *   SAFETY_EMERGENCY_NUMBER_LABEL  how to label it, e.g. "Police emergency"
 *   SAFETY_OFFICER_CONTACT         official Women Safety Officer contact
 *   SAFETY_OFFICER_CONTACT_LABEL   how to label it, e.g. "Women Safety Officer"
 *   SAFETY_OFFICER_CONTACT_HOURS   availability text, e.g. "24x7" or "9am-6pm"
 *
 * Deliberately absent: any responder user record. A SAFETY_RESPONDER's personal
 * phone number is never read here. The backend never returns a list of
 * responder accounts to a woman.
 */

const MAX_NUMBER_LENGTH = 32;
const MAX_LABEL_LENGTH = 80;

// A number is free text on purpose: emergency numbers differ per country and
// include short codes, extensions and long national formats. This is a
// plausibility check against injecting junk into a safety screen, NOT a
// validation that the number is real.
const isPlausibleNumber = (value) => {
  const cleaned = String(value).trim();
  if (!cleaned || cleaned.length > MAX_NUMBER_LENGTH) return false;
  // Must start with a + or a digit, and contain at least 3 digits.
  if (!/^\+?[0-9]/.test(cleaned)) return false;
  const digitCount = (cleaned.match(/[0-9]/g) || []).length;
  return digitCount >= 3;
};

// The officer side may be a controlled contact METHOD rather than a number, so
// an official mailbox is accepted too. Still a plausibility check only.
const isPlausibleContactMethod = (value) => {
  const cleaned = String(value).trim();
  if (isPlausibleNumber(cleaned)) return true;
  if (cleaned.length > MAX_LABEL_LENGTH) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned);
};

const clean = (value, maxLength) => {
  if (value === undefined || value === null) return null;
  const text = String(value).trim().replace(/[\r\n\t]+/g, ' ');
  if (!text) return null;
  return text.slice(0, maxLength);
};

/**
 * A contact that was configured but is not usable is reported as not
 * configured, with the reason kept server-side in the log. Showing a
 * half-typed value in a safety screen is not better than showing nothing.
 */
const readConfigured = (numberVar, labelVar, log, validate = isPlausibleNumber) => {
  const raw = clean(process.env[numberVar], MAX_LABEL_LENGTH);
  if (!raw) return null;
  if (!validate(raw)) {
    log('warn', `${numberVar} is set but does not look like a usable number, so it is treated as not configured`);
    return null;
  }
  return {
    value: raw,
    label: clean(process.env[labelVar], MAX_LABEL_LENGTH) || null,
  };
};

/**
 * The public shape. Safe to return to a WOMEN_USER: it contains only
 * operator-declared strings, never a user, never an identifier, never a
 * clearance or role value.
 */
const getOfficialContacts = (logger) => {
  const log = (level, message) => {
    if (logger && typeof logger[level] === 'function') logger[level](`[safetyContacts] ${message}`);
  };

  const emergency = readConfigured('SAFETY_EMERGENCY_NUMBER', 'SAFETY_EMERGENCY_NUMBER_LABEL', log);
  const officer = readConfigured('SAFETY_OFFICER_CONTACT', 'SAFETY_OFFICER_CONTACT_LABEL', log, isPlausibleContactMethod);

  return {
    emergency: emergency
      ? {
          configured: true,
          number: emergency.value,
          label: emergency.label || 'Police / Emergency',
          // Never implied: nothing is dispatched by DETECTRA.
          integration: 'NONE',
        }
      : {
          configured: false,
          number: null,
          label: null,
          integration: 'NONE',
          unavailableMessage: 'Emergency contact number is not configured.',
        },
    safetyOfficer: officer
      ? {
          configured: true,
          contact: officer.value,
          label: officer.label || 'Women Safety Officer',
          availability: clean(process.env.SAFETY_OFFICER_CONTACT_HOURS, MAX_LABEL_LENGTH) || null,
          // Deliberately absent: a responder list, a responder name, a responder
          // phone number, or any availability the backend cannot actually know.
          responderDirectory: false,
        }
      : {
          configured: false,
          contact: null,
          label: null,
          availability: null,
          responderDirectory: false,
          unavailableMessage: 'Women Safety Officer contact is not configured.',
        },
    // Stated once, so no client has to infer it: this deployment has no SMS,
    // no phone dispatch and no push integration for the personal safety
    // service. An SOS is recorded and shown to authorized responders in
    // DETECTRA; nothing leaves the platform on her behalf.
    externalDispatch: {
      sms: false,
      voiceCall: false,
      pushNotification: false,
      policeDispatch: false,
      message:
        'Sending SOS records your request in DETECTRA. It does not call or text anyone automatically.',
    },
  };
};

module.exports = { getOfficialContacts, isPlausibleNumber, isPlausibleContactMethod };
