const fs = require('fs');
const path = require('path');

/**
 * Reports security-relevant configuration state WITHOUT ever printing secret
 * values. Returns structured lists so admins can act on gaps.
 */
const reportSecurityConfig = () => {
  const configured = [];
  const missing = [];
  const unsafe = [];
  const notes = [];

  const checkSecret = (name, minLength = 0) => {
    const value = process.env[name];
    if (!value) {
      missing.push(name);
      return;
    }
    if (minLength && value.length < minLength) {
      unsafe.push(`${name} is present but shorter than ${minLength} characters`);
      return;
    }
    configured.push(name);
  };

  checkSecret('JWT_SECRET', 32);

  if (process.env.MONGO_URI) configured.push('MONGO_URI');
  else missing.push('MONGO_URI');

  const cors = (process.env.CORS_ORIGINS || 'http://localhost:3000').split(',');
  if (cors.some((origin) => origin.trim() === '*')) {
    unsafe.push('CORS_ORIGINS contains wildcard "*"; restrict to known origins');
  } else {
    configured.push('CORS_ORIGINS');
  }

  if (process.env.NODE_ENV === 'production') {
    configured.push('NODE_ENV=production');
  } else {
    notes.push('NODE_ENV is not "production"; API error responses may include stack traces');
  }

  if (process.env.TRUST_PROXY === 'true') {
    configured.push('TRUST_PROXY=1 (express trust proxy enabled)');
  }

  const firebaseConfigured =
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY);
  if (firebaseConfigured) configured.push('Firebase service account');
  else notes.push('Firebase credentials not found; firebase-login flows will be unavailable');

  const serviceAccountPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (serviceAccountPath) {
    try {
      const raw = fs.readFileSync(path.resolve(serviceAccountPath), 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed.private_key) unsafe.push('Google service account file is missing private_key');
    } catch {
      unsafe.push('GOOGLE_APPLICATION_CREDENTIALS points to an unreadable file');
    }
  }

  if (process.env.JWT_EXPIRE && process.env.JWT_EXPIRE.endsWith('d')) {
    const days = parseInt(process.env.JWT_EXPIRE, 10);
    if (days > 1) notes.push(`JWT_EXPIRE is ${days}d; shorter-lived access tokens are recommended`);
  }

  // Address lookup is keyless (OpenStreetMap Nominatim via a server-side proxy),
  // so there is no secret to check — only whether it has been switched off.
  if (String(process.env.GEOCODING_ENABLED || 'true').toLowerCase() !== 'false') {
    configured.push('Address lookup (OpenStreetMap Nominatim, no key required)');
  } else {
    notes.push('Address lookup is disabled (GEOCODING_ENABLED=false)');
  }

  return { configured, missing, unsafe, notes };
};

module.exports = { reportSecurityConfig };