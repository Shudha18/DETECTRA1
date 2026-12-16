const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const auditService = require('./audit.service');
const { ROLES, ROLE_PERMISSIONS, AUDIT_EVENTS, SECURITY_EVENTS, SEVERITY } = require('../utils/constants');
const logger = require('../utils/logger');

const generateTokenPair = (user) => {
  const accessToken = jwt.sign(
    { id: user._id, email: user.email, role: user.role, iss: 'capstone-api', aud: 'capstone-web' },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRE || '24h' }
  );

  const refreshToken = jwt.sign(
    { id: user._id, type: 'refresh', iss: 'capstone-api', aud: 'capstone-web' },
    process.env.JWT_SECRET,
    { expiresIn: '30d' }
  );

  return { accessToken, refreshToken };
};

const LOGIN_THROTTLE = {
  maxFailures: 5,
  windowMs: 10 * 60 * 1000,
  blockMs: 15 * 60 * 1000,
};

const loginThrottle = new Map();

const checkLoginBlocked = (email) => {
  const record = loginThrottle.get(email);
  if (record && record.blockedUntil && Date.now() < record.blockedUntil) {
    return record.blockedUntil;
  }
  return null;
};

const recordLoginFailure = (email) => {
  const now = Date.now();
  const record = loginThrottle.get(email);
  let blockedUntil = null;

  if (!record || now - record.firstFailedAt > LOGIN_THROTTLE.windowMs) {
    loginThrottle.set(email, { count: 1, firstFailedAt: now, blockedUntil: null });
  } else {
    record.count += 1;
    if (record.count >= LOGIN_THROTTLE.maxFailures) {
      blockedUntil = now + LOGIN_THROTTLE.blockMs;
      record.blockedUntil = blockedUntil;
      record.count = 0;
    }
  }

  return blockedUntil;
};

const clearLoginFailure = (email) => {
  loginThrottle.delete(email);
};

class AuthService {
  async register(userData, req) {
    const { name, email, password, role, phone, department, badgeNumber } = userData;

    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      throw Object.assign(new Error('Email already registered'), { statusCode: 409 });
    }

    // Public (unauthenticated) self-registration must NEVER grant an elevated
    // role. Only the Women Safety public profile may self-register; every
    // internal role (investigation, senior, super, forensic, legal, court,
    // auditor, safety responder, super admin) is provisioned by an
    // administrator only. Requesting an elevated role is rejected outright so a
    // public user cannot select (or accidentally default into) investigator
    // class permissions.
    if (role && String(role) !== ROLES.WOMEN_USER) {
      throw Object.assign(
        new Error('This role must be provisioned by an administrator. Public registration creates a Women Safety account only.'),
        { statusCode: 403 }
      );
    }

    const roleToAssign = ROLES.WOMEN_USER;

    const rolePermissions = ROLE_PERMISSIONS[roleToAssign] || [];

    const user = await User.create({
      name,
      email: email.toLowerCase(),
      password,
      role: roleToAssign,
      phone,
      department,
      badgeNumber,
      permissions: rolePermissions,
      isActive: true,
    });

    const { accessToken, refreshToken } = generateTokenPair(user);

    user.refreshTokens = [refreshToken];
    await user.save({ validateBeforeSave: false });

    await auditService.log(
      AUDIT_EVENTS.USER_CREATED,
      user._id,
      'User',
      user._id,
      { email: user.email, role: user.role, method: 'register' },
      req
    );

    logger.info(`User registered: ${user.email} as ${user.role}`);

    // Women Safety: give a brand-new WOMEN_USER her private safety profile
    // straight away, so the 4-step on-boarding indicator starts at step 1
    // instead of 404-ing. Lazy-required to keep this module's import graph
    // unchanged, and the profile is created lazily on first access anyway, so
    // a failure here can never fail a successful registration.
    if (user.role === ROLES.WOMEN_USER) {
      const safetyProfileService = require('./safetyProfile.service');
      await safetyProfileService.createForNewUser(user._id);
    }

    return {
      token: accessToken,
      refreshToken,
      user: user.toSafeObject(),
    };
  }

  /**
   * Resolve a Women Safety sign-in identifier to the stored account.
   *
   * DETECTRA identifies accounts by email, but the safety product asks for
   * "mobile number or email" because that is what a woman in a hurry has. The
   * lookup happens HERE, on the server, against the real stored fields.
   *
   * It deliberately does not manufacture an email address out of the phone
   * number. Synthesising something like "98765@women-safety.local" and signing
   * in with it would be a fake credential path, and it would silently fail for
   * any account whose email is not that string.
   *
   * Phone numbers are compared on digits only, so "+91 98765 43210",
   * "09876543210" and "98765 43210" all reach the same account without the user
   * having to know how DETECTRA stores them.
   *
   * Returns null when nothing matches, which the caller reports as a single
   * generic failure so the endpoint cannot be used to discover which numbers or
   * addresses are registered.
   */
  async _resolveSafetyIdentifier(identifier) {
    const raw = String(identifier == null ? '' : identifier).trim();
    if (!raw) return null;

    if (raw.includes('@')) {
      return User.findOne({ email: raw.toLowerCase() }).select('+password +refreshTokens');
    }

    // Digits only. A 7-digit floor keeps a stray single digit from matching.
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 7) return null;

    // Match the stored number regardless of how it was formatted.
    //
    // A plain `/9876543210$/` suffix is NOT enough: a number stored as
    // "+91 98765 43210" ends with a space before "43210", so a woman who typed
    // "09876543210" would be refused and could only sign in by reproducing the
    // exact spacing we happened to store. This pattern allows an optional
    // non-digit separator between each digit and anchors at the end.
    const suffix = digits.slice(-10);
    const flexibleSuffix = new RegExp(`${suffix.split('').join('\\D?')}$`);

    // `phone` is NOT a unique field, so more than one woman can legitimately
    // hold the same number. `limit(2)` is deliberate: silently taking the first
    // match could sign one woman into another's account, which is the single
    // worst failure this endpoint could have.
    const matches = await User.find({
      $or: [{ phone: raw }, { phone: digits }, { phone: flexibleSuffix }],
    })
      .limit(2)
      .select('+password +refreshTokens');

    const list = Array.isArray(matches) ? matches : [];
    if (list.length === 0) return null;
    if (list.length > 1) {
      // Ambiguous. Reported exactly like "no such account" so the caller learns
      // nothing beyond what a wrong password already tells them.
      return null;
    }
    return list[0];
  }

  /**
   * The throttle key for a safety identifier.
   *
   * Phone numbers MUST be reduced to digits before they are keyed. Otherwise
   * "+91 98765 43210", "09876543210" and "987-654-3210" are three separate
   * buckets, and an attacker with the number simply reformats it to reset the
   * counter — turning a working brute-force limit into no limit at all.
   */
  _safetyThrottleKey(identifier) {
    const raw = String(identifier == null ? '' : identifier).trim().toLowerCase();
    if (raw.includes('@')) return `safety:${raw}`;
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 7) return `safety:invalid:${raw}`;
    // The last 10 digits identify an Indian subscriber number regardless of how
    // the country code or spacing was typed.
    return `safety:phone:${digits.slice(-10)}`;
  }

  /**
   * Women Safety sign-in.
   *
   * Same credential verification, token issuance, throttling and audit trail as
   * `login()` — deliberately delegated rather than copied, so the two entry
   * points cannot drift apart. The ONE difference is the audience:
   *
   *   - it accepts a mobile number or an email;
   *   - it refuses any account that is not the existing ROLES.WOMEN_USER.
   *
   * That refusal is the server half of the product separation. Without it, a
   * DETECTRA officer's credentials typed into the survivor's sign-in page would
   * mint a valid internal session inside the personal safety product, and the
   * UI would be the only thing keeping the two worlds apart.
   */
  async loginWomenSafety(identifier, password, req) {
    // Throttled on the NORMALISED identifier (digits only for a phone), so
    // reformatting the same number cannot buy a fresh set of attempts.
    const throttleKey = this._safetyThrottleKey(identifier);
    const blockedUntil = checkLoginBlocked(throttleKey);
    if (blockedUntil) {
      throw Object.assign(new Error('Too many failed attempts. Please try again later.'), {
        statusCode: 429,
      });
    }

    const user = await this._resolveSafetyIdentifier(identifier);

    // One message for "no such account", "wrong password" and "not a safety
    // account" alike. Distinguishing them would let anyone enumerate which
    // mobile numbers hold a DETECTRA account.
    const genericFailure = Object.assign(new Error('Invalid credentials'), { statusCode: 401 });

    if (!user) {
      recordLoginFailure(throttleKey);
      await auditService.log(
        AUDIT_EVENTS.LOGIN_FAILED,
        null,
        'User',
        null,
        { reason: 'unknown_safety_identifier' },
        req
      );
      throw genericFailure;
    }

    if (!user.isActive) {
      await auditService.log(
        AUDIT_EVENTS.LOGIN_FAILED,
        user._id,
        'User',
        user._id,
        { reason: 'deactivated' },
        req
      );
      throw genericFailure;
    }

    if (user.role !== ROLES.WOMEN_USER) {
      // Recorded as a failed sign-in for this product. The role is recorded for
      // the audit trail; it is never returned to the client from this endpoint.
      recordLoginFailure(throttleKey);
      await auditService.log(
        AUDIT_EVENTS.LOGIN_FAILED,
        user._id,
        'User',
        user._id,
        { reason: 'not_women_user', attemptedRole: user.role },
        req
      );
      throw genericFailure;
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      const blocked = recordLoginFailure(throttleKey);
      if (blocked) {
        await auditService.log(
          SECURITY_EVENTS.ACCOUNT_LOCKED,
          user._id,
          'User',
          user._id,
          { reason: 'safety_login_failures_threshold_exceeded' },
          req,
          { severity: SEVERITY.HIGH, result: 'FAILURE' }
        );
      }
      await auditService.log(
        AUDIT_EVENTS.LOGIN_FAILED,
        user._id,
        'User',
        user._id,
        { reason: 'wrong_password' },
        req
      );
      throw genericFailure;
    }

    clearLoginFailure(throttleKey);

    const { accessToken, refreshToken } = generateTokenPair(user);

    if (!user.refreshTokens) user.refreshTokens = [];
    user.refreshTokens.push(refreshToken);
    if (user.refreshTokens.length > 5) {
      user.refreshTokens = user.refreshTokens.slice(-5);
    }
    user.lastLogin = new Date();
    await user.save({ validateBeforeSave: false });

    await auditService.log(
      AUDIT_EVENTS.USER_LOGIN,
      user._id,
      'User',
      user._id,
      { email: user.email, surface: 'women_safety' },
      req
    );

    logger.info(`Women Safety user logged in: ${user.email}`);

    return {
      token: accessToken,
      refreshToken,
      user: user.toSafeObject(),
      mfaEnabled: user.mfaEnabled,
    };
  }

  async login(email, password, req) {
    const emailKey = String(email || '').toLowerCase();

    const blockedUntil = checkLoginBlocked(emailKey);
    if (blockedUntil) {
      await auditService.log(
        AUDIT_EVENTS.LOGIN_FAILED,
        null,
        'User',
        null,
        { email: emailKey, reason: 'throttled' },
        req,
        { severity: SEVERITY.MEDIUM }
      );
      throw Object.assign(new Error('Too many failed attempts. Please try again later.'), { statusCode: 429 });
    }

    const user = await User.findOne({ email: emailKey }).select('+password +refreshTokens');
    if (!user) {
      const blocked = recordLoginFailure(emailKey);
      if (blocked) {
        await auditService.log(
          SECURITY_EVENTS.ACCOUNT_LOCKED,
          null,
          'User',
          null,
          { email: emailKey, reason: 'login_failures_threshold_exceeded' },
          req,
          { severity: SEVERITY.HIGH, result: 'FAILURE' }
        );
      }
      await auditService.log(
        AUDIT_EVENTS.LOGIN_FAILED,
        null,
        'User',
        null,
        { email: emailKey, reason: 'unknown_email' },
        req
      );
      throw Object.assign(new Error('Invalid email or password'), { statusCode: 401 });
    }

    if (!user.isActive) {
      await auditService.log(
        AUDIT_EVENTS.LOGIN_FAILED,
        user._id,
        'User',
        user._id,
        { email: user.email, reason: 'deactivated' },
        req
      );
      throw Object.assign(new Error('Account has been deactivated'), { statusCode: 403 });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      const blocked = recordLoginFailure(emailKey);
      if (blocked) {
        await auditService.log(
          SECURITY_EVENTS.ACCOUNT_LOCKED,
          user._id,
          'User',
          user._id,
          { email: user.email, reason: 'login_failures_threshold_exceeded' },
          req,
          { severity: SEVERITY.HIGH, result: 'FAILURE' }
        );
      }
      await auditService.log(
        AUDIT_EVENTS.LOGIN_FAILED,
        user._id,
        'User',
        user._id,
        { email: user.email, reason: 'wrong_password' },
        req
      );
      throw Object.assign(new Error('Invalid email or password'), { statusCode: 401 });
    }

    clearLoginFailure(emailKey);

    const { accessToken, refreshToken } = generateTokenPair(user);

    if (!user.refreshTokens) user.refreshTokens = [];
    user.refreshTokens.push(refreshToken);
    if (user.refreshTokens.length > 5) {
      user.refreshTokens = user.refreshTokens.slice(-5);
    }
    user.lastLogin = new Date();
    await user.save({ validateBeforeSave: false });

    await auditService.log(
      AUDIT_EVENTS.USER_LOGIN,
      user._id,
      'User',
      user._id,
      { email: user.email },
      req
    );

    logger.info(`User logged in: ${user.email}`);

    return {
      token: accessToken,
      refreshToken,
      user: user.toSafeObject(),
      mfaEnabled: user.mfaEnabled,
    };
  }

  async loginWithFirebase(idToken, req) {
    const { getFirebaseApp } = require('../config/firebase');
    const firebaseApp = getFirebaseApp();
    if (!firebaseApp) {
      throw Object.assign(new Error('Firebase not configured'), { statusCode: 500 });
    }

    const { getAuth } = require('firebase-admin/auth');
    const decoded = await getAuth().verifyIdToken(idToken);

    // Find existing MongoDB user by Firebase UID or email
    let user = await User.findOne({ firebaseUid: decoded.uid });
    if (!user) {
      user = await User.findOne({ email: decoded.email?.toLowerCase() });
      if (user && !user.firebaseUid) {
        // Link existing MongoDB user to Firebase UID
        user.firebaseUid = decoded.uid;
        await user.save({ validateBeforeSave: false });
      }
    }

    if (!user) {
      // A Firebase account exists but was never provisioned into DETECTRA -
      // typically a registration whose backend step did not complete. Say what
      // to do instead of leaving a dead end.
      throw Object.assign(
        new Error(
          'This account is not set up yet. Please complete Women Safety registration with the email and password you chose.'
        ),
        { statusCode: 403 }
      );
    }

    if (!user.isActive) {
      throw Object.assign(new Error('Account has been deactivated'), { statusCode: 403 });
    }

    const { accessToken, refreshToken } = generateTokenPair(user);

    if (!user.refreshTokens) user.refreshTokens = [];
    user.refreshTokens.push(refreshToken);
    user.lastLogin = new Date();
    await user.save({ validateBeforeSave: false });

    await auditService.log(
      AUDIT_EVENTS.USER_LOGIN,
      user._id,
      'User',
      user._id,
      { email: user.email, method: 'firebase' },
      req
    );

    logger.info(`Firebase login: ${user.email}`);

    return {
      token: accessToken,
      refreshToken,
      user: user.toSafeObject(),
    };
  }

  /**
   * Women Safety sign-in for accounts whose credentials Firebase owns.
   *
   * WHY THIS EXISTS: when Firebase is configured, registration provisions the
   * account through Firebase and stores NO bcrypt password. So
   * `loginWomenSafety(identifier, password)` — which compares a native password
   * — cannot authenticate those accounts, and the safety sign-in page would
   * reject a perfectly valid user. The existing `/auth/firebase-login` endpoint
   * does not restrict the audience, so routing safety sign-ins there would let a
   * staff account obtain a session inside the survivor's product.
   *
   * So the credential work is REUSED, not copied: `loginWithFirebase` performs
   * the verified-token → account resolution → token-pair issuance, and this
   * wrapper adds the single missing rule — the audience must be WOMEN_USER.
   *
   * The refusal is audited and reported as a generic failure, exactly like the
   * native path, so nothing here can be used to probe which accounts exist.
   */
  async loginWomenSafetyWithFirebase(idToken, req) {
    const result = await this.loginWithFirebase(idToken, req);

    if (!result || !result.user || result.user.role !== ROLES.WOMEN_USER) {
      await auditService.log(
        AUDIT_EVENTS.LOGIN_FAILED,
        result && result.user ? result.user._id : null,
        'User',
        result && result.user ? result.user._id : null,
        {
          reason: 'not_women_user',
          attemptedRole: result && result.user ? result.user.role : undefined,
          surface: 'women_safety',
        },
        req
      );
      throw Object.assign(new Error('Invalid credentials'), { statusCode: 401 });
    }

    return result;
  }

  async refreshToken(refreshTokenStr, req) {
    if (!refreshTokenStr) {
      throw Object.assign(new Error('Refresh token required'), { statusCode: 400 });
    }

    let decoded;
    try {
      decoded = jwt.verify(refreshTokenStr, process.env.JWT_SECRET);
    } catch (err) {
      await auditService.log(
        SECURITY_EVENTS.TOKEN_FAILURE,
        null,
        'User',
        null,
        { reason: 'invalid_or_expired_refresh_token' },
        req,
        { severity: SEVERITY.MEDIUM, result: 'FAILURE' }
      );
      throw Object.assign(new Error('Invalid or expired refresh token'), { statusCode: 401 });
    }

    if (decoded.type !== 'refresh') {
      throw Object.assign(new Error('Invalid token type'), { statusCode: 401 });
    }

    const user = await User.findById(decoded.id).select('+refreshTokens');
    if (!user) {
      throw Object.assign(new Error('User not found'), { statusCode: 401 });
    }

    if (!user.isActive) {
      throw Object.assign(new Error('Account has been deactivated'), { statusCode: 403 });
    }

    if (!user.refreshTokens || !user.refreshTokens.includes(refreshTokenStr)) {
      logger.warn(`Refresh token reuse detected for user: ${user.email}`);
      await auditService.log(
        SECURITY_EVENTS.TOKEN_FAILURE,
        user._id,
        'User',
        user._id,
        { email: user.email, reason: 'refresh_token_reuse' },
        req,
        { severity: SEVERITY.HIGH, result: 'FAILURE' }
      );
      user.refreshTokens = [];
      await user.save({ validateBeforeSave: false });
      throw Object.assign(new Error('Token reuse detected. Please login again.'), { statusCode: 401 });
    }

    user.refreshTokens = user.refreshTokens.filter((t) => t !== refreshTokenStr);
    const { accessToken, refreshToken: newRefreshToken } = generateTokenPair(user);
    user.refreshTokens.push(newRefreshToken);
    await user.save({ validateBeforeSave: false });

    return {
      token: accessToken,
      refreshToken,
      user: user.toSafeObject(),
    };
  }

  /**
   * Provision a Women Safety account from a verified Firebase ID token.
   *
   * Why this exists: `POST /auth/firebase-login` is a LOGIN endpoint. It refuses
   * any uid that has no MongoDB record yet ("Account not provisioned", 403), so
   * the browser registration flow could never finish its first attempt when
   * Firebase was the configured provider — it created the Firebase user, failed
   * to provision the backend profile, and every retry then failed with
   * `auth/email-already-in-use`. This method closes that hole.
   *
   * Guarantees:
   *  - identity (uid + email) comes from the VERIFIED token, never the request
   *    body, so a client cannot provision somebody else's address;
   *  - the role is always the existing ROLES.WOMEN_USER with the existing
   *    ROLE_PERMISSIONS.WOMEN_USER — no role is ever read from the client;
   *  - no password is stored: Firebase owns the credential;
   *  - idempotent: re-running for an already-provisioned account links/refreshes
   *    it instead of creating a duplicate, which is what makes a retry after a
   *    half-finished registration safe.
   */
  async registerWithFirebaseToken({ idToken, name, phone }, req) {
    const { getFirebaseApp } = require('../config/firebase');
    const firebaseApp = getFirebaseApp();
    if (!firebaseApp) {
      throw Object.assign(new Error('Firebase not configured'), { statusCode: 500 });
    }
    const { getAuth } = require('firebase-admin/auth');

    let decoded;
    try {
      decoded = await getAuth().verifyIdToken(idToken);
    } catch (err) {
      throw Object.assign(new Error('Invalid or expired authentication token'), {
        statusCode: 401,
      });
    }

    const uid = decoded.uid;
    const email = String(decoded.email || '').trim().toLowerCase();
    if (!uid || !email) {
      throw Object.assign(
        new Error('This account cannot be registered for Women Safety'),
        { statusCode: 400 }
      );
    }

    const roleToAssign = ROLES.WOMEN_USER;
    const rolePermissions = ROLE_PERMISSIONS[roleToAssign] || [];

    // Idempotent lookup: prefer the uid, fall back to the verified email so an
    // account provisioned natively earlier can be linked rather than rejected.
    let user = await User.findOne({ firebaseUid: uid });
    if (!user) user = await User.findOne({ email });
    const isNewUser = !user;

    if (user) {
      // Never take over an account that already holds an internal role. A
      // Women Safety registration must not be able to hijack, re-point or
      // downgrade an employee account that happens to share the address.
      if (user.role !== ROLES.WOMEN_USER) {
        throw Object.assign(
          new Error('This email belongs to a staff account. Sign in with your staff credentials.'),
          { statusCode: 409 }
        );
      }
      if (!user.isActive) {
        throw Object.assign(new Error('Account has been deactivated'), { statusCode: 403 });
      }
      if (!user.firebaseUid) user.firebaseUid = uid;
      // Only fill gaps; never overwrite what the user already set up.
      if (!user.name && name) user.name = name;
      if (!user.phone && phone) user.phone = phone;
    } else {
      user = await User.create({
        name,
        email,
        role: roleToAssign,
        permissions: rolePermissions,
        phone,
        firebaseUid: uid,
        isActive: true,
        // No password: Firebase Authentication owns this credential.
      });
    }

    const { accessToken, refreshToken } = generateTokenPair(user);

    user.refreshTokens = user.refreshTokens || [];
    user.refreshTokens.push(refreshToken);
    user.lastLogin = new Date();
    await user.save({ validateBeforeSave: false });

    await auditService.log(
      AUDIT_EVENTS.USER_CREATED,
      user._id,
      'User',
      user._id,
      { email: user.email, role: user.role, method: 'firebase-register' },
      req
    );

    logger.info(`Women Safety user registered via Firebase: ${user.email} as ${user.role}`);

    // Same bootstrap the native path performs, so the 4-step indicator starts
    // at step 1 instead of 404-ing. Only for a genuinely new user: a repeated
    // call must not attempt a second insert (the unique index on userId would
    // reject it). Failures here must not fail a registration that already
    // succeeded, and the profile is created lazily on first access anyway.
    if (isNewUser) {
      try {
        const safetyProfileService = require('./safetyProfile.service');
        await safetyProfileService.createForNewUser(user._id);
      } catch (err) {
        logger.error(
          `SafetyProfile bootstrap failed for ${user.email}: ${err.message}. It is created lazily on first access.`
        );
      }
    }

    return {
      token: accessToken,
      refreshToken,
      user: user.toSafeObject(),
      // Consumed by the controller for the HTTP status only (201 new / 200
      // recovered). It carries no user data.
      created: isNewUser,
    };
  }

  async logout(userId, refreshToken, req) {
    const user = await User.findById(userId).select('+refreshTokens');
    if (user && user.refreshTokens) {
      user.refreshTokens = refreshToken
        ? user.refreshTokens.filter((t) => t !== refreshToken)
        : [];
      await user.save({ validateBeforeSave: false });
    }
    await auditService.log(
      SECURITY_EVENTS.USER_LOGOUT,
      userId,
      'User',
      userId,
      { email: user ? user.email : null },
      req
    );
    return true;
  }

  async enableMFA(userId, req) {
    const user = await User.findById(userId).select('+mfaSecret');
    if (!user) {
      throw Object.assign(new Error('User not found'), { statusCode: 404 });
    }

    const secret = crypto.randomBytes(20).toString('hex');
    user.mfaSecret = secret;
    await user.save({ validateBeforeSave: false });

    await auditService.log(
      AUDIT_EVENTS.MFA_ENABLED,
      user._id,
      'User',
      user._id,
      { email: user.email, reason: 'secret_generated' },
      req
    );

    return {
      secret,
      message: 'MFA secret generated. Store this securely.',
    };
  }

  async verifyMFA(userId, code, req) {
    const user = await User.findById(userId).select('+mfaSecret');
    if (!user) {
      throw Object.assign(new Error('User not found'), { statusCode: 404 });
    }

    if (!user.mfaSecret) {
      throw Object.assign(new Error('MFA not enabled'), { statusCode: 400 });
    }

    const { authenticator } = require('otplib');
    const isValid = authenticator.verify({ token: code, secret: user.mfaSecret });

    if (!isValid) {
      await auditService.log(
        SECURITY_EVENTS.MFA_FAILURE,
        user._id,
        'User',
        user._id,
        { email: user.email, reason: 'invalid_code' },
        req,
        { severity: SEVERITY.MEDIUM, result: 'FAILURE' }
      );
      throw Object.assign(new Error('Invalid MFA code'), { statusCode: 401 });
    }

    if (!user.mfaEnabled) {
      user.mfaEnabled = true;
      await user.save({ validateBeforeSave: false });
    }

    await auditService.log(
      SECURITY_EVENTS.MFA_SUCCESS,
      user._id,
      'User',
      user._id,
      { email: user.email },
      req
    );

    const { accessToken, refreshToken } = generateTokenPair(user);

    logger.info(`MFA verified for user: ${user.email}`);

    return {
      token: accessToken,
      refreshToken,
      user: user.toSafeObject(),
      mfaEnabled: true,
    };
  }

  async getProfile(userId) {
    const user = await User.findById(userId);
    if (!user) {
      throw Object.assign(new Error('User not found'), { statusCode: 404 });
    }
    return user.toSafeObject();
  }

  async updateProfile(userId, updateData, req) {
    const disallowedFields = ['role', 'permissions', 'isActive', 'password', 'firebaseUid'];
    for (const field of disallowedFields) {
      delete updateData[field];
    }

    const hasUpdates = updateData && Object.keys(updateData).length > 0;
    const previousUser = hasUpdates ? await User.findById(userId) : null;

    const user = await User.findByIdAndUpdate(userId, updateData, { new: true, runValidators: true });
    if (!user) {
      throw Object.assign(new Error('User not found'), { statusCode: 404 });
    }

    if (req && hasUpdates && previousUser) {
      const auditableFields = ['name', 'email', 'phone', 'department', 'badgeNumber'];
      const changes = {};
      auditableFields.forEach((field) => {
        const before = previousUser[field] ? String(previousUser[field]) : '';
        const after = user[field] ? String(user[field]) : '';
        if (before !== after) changes[field] = { before: before || null, after: after || null };
      });
      if (Object.keys(changes).length > 0) {
        await auditService.log(
          AUDIT_EVENTS.USER_UPDATED,
          user._id,
          'User',
          user._id,
          { email: user.email, changes, method: 'self_profile' },
          req
        );
      }
    }

    logger.info(`Profile updated: ${user.email}`);
    return user.toSafeObject();
  }

  async changePassword(userId, currentPassword, newPassword, req) {
    const user = await User.findById(userId).select('+password');
    if (!user) {
      throw Object.assign(new Error('User not found'), { statusCode: 404 });
    }

    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      throw Object.assign(new Error('Current password is incorrect'), { statusCode: 401 });
    }

    user.password = newPassword;
    user.refreshTokens = [];
    await user.save();

    await auditService.log(
      AUDIT_EVENTS.PASSWORD_CHANGED,
      user._id,
      'User',
      user._id,
      { email: user.email },
      req
    );

    logger.info(`Password changed: ${user.email}`);
    return true;
  }
}

module.exports = new AuthService();
