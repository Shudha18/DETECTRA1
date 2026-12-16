const authService = require('../services/auth.service');
const { sendSuccess, sendError } = require('../utils/response');
const logger = require('../utils/logger');

exports.register = async (req, res, next) => {
  try {
    const result = await authService.register(req.body, req);
    return sendSuccess(res, result, 'Registration successful', 201);
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    logger.error(`Registration error: ${error.message}`);
    next(error);
  }
};

exports.registerWomenSafety = async (req, res, next) => {
  try {
    // Delegates to the SAME registration path as /auth/register, which already
    // refuses every role except WOMEN_USER, assigns ROLE_PERMISSIONS.WOMEN_USER,
    // bootstraps the SafetyProfile and issues the token pair. Nothing about
    // account creation is duplicated here.
    //
    // The body is NOT spread. An explicit allowlist is forwarded, so nothing a
    // client invents — a `role`, an `isActive` flag, a `permissions` array, or
    // an identity document such as `aadhaarNumber` — can ever reach account
    // creation just because Mongoose happens to drop it. Women Safety must
    // never collect or store a government identity document.
    //
    // Two providers, one outcome (a WOMEN_USER):
    //  - `idToken` present -> Firebase already owns the credential, so the
    //    verified token is the source of truth for the uid/email and no
    //    password is accepted or stored. This path is idempotent, which is what
    //    lets a user recover a registration whose backend step never completed.
    //  - no `idToken` -> the existing native path, which stores a bcrypt hash.
    const { name, email, password, phone, idToken } = req.body;

    if (idToken) {
      const result = await authService.registerWithFirebaseToken({ idToken, name, phone }, req);
      const wasCreated = result.created;
      delete result.created;
      return sendSuccess(
        res,
        result,
        wasCreated ? 'Account created successfully' : 'Account already registered',
        wasCreated ? 201 : 200
      );
    }

    const result = await authService.register({ name, email, password, phone }, req);
    return sendSuccess(res, result, 'Account created successfully', 201);
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    logger.error(`Women Safety registration error: ${error.message}`);
    next(error);
  }
};

exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const result = await authService.login(email, password, req);
    return sendSuccess(res, result, 'Login successful');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    logger.error(`Login error: ${error.message}`);
    next(error);
  }
};

/**
 * Women Safety sign-in.
 *
 * A second ENTRY POINT, not a second authentication system: it delegates to
 * authService.loginWomenSafety, which performs the same credential check, token
 * issuance and audit logging as POST /auth/login, and additionally accepts a
 * mobile number and refuses any account that is not a WOMEN_USER.
 *
 * Both the failure copy and the 401 are identical to the internal login so this
 * endpoint cannot be used to discover which phone numbers hold an account.
 */
exports.loginWomenSafety = async (req, res, next) => {
  try {
    const { identifier, password } = req.body;
    const result = await authService.loginWomenSafety(identifier, password, req);
    return sendSuccess(res, result, 'Login successful');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    logger.error(`Women Safety login error: ${error.message}`);
    next(error);
  }
};

exports.womenSafetyFirebaseLogin = async (req, res, next) => {
  try {
    const { idToken } = req.body;
    if (!idToken) {
      return sendError(res, 'Firebase ID token required', 400);
    }
    const result = await authService.loginWomenSafetyWithFirebase(idToken, req);
    return sendSuccess(res, result, 'Login successful');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    logger.error(`Women Safety Firebase login error: ${error.message}`);
    return sendError(res, 'Login failed', 500);
  }
};

exports.firebaseLogin = async (req, res, next) => {
  try {
    const { idToken } = req.body;
    if (!idToken) {
      return sendError(res, 'Firebase ID token required', 400);
    }
    const result = await authService.loginWithFirebase(idToken, req);
    return sendSuccess(res, result, 'Firebase login successful');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    logger.error(`Firebase login error: ${error.message}`);
    next(error);
  }
};

exports.logout = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    await authService.logout(req.user.id, refreshToken, req);
    return sendSuccess(res, null, 'Logged out successfully');
  } catch (error) {
    logger.error(`Logout error: ${error.message}`);
    next(error);
  }
};

exports.enableMFA = async (req, res, next) => {
  try {
    const result = await authService.enableMFA(req.user.id, req);
    return sendSuccess(res, result, 'MFA secret generated');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    logger.error(`MFA enable error: ${error.message}`);
    next(error);
  }
};

exports.verifyMFA = async (req, res, next) => {
  try {
    const { code } = req.body;
    const result = await authService.verifyMFA(req.user.id, code, req);
    return sendSuccess(res, result, 'MFA verified successfully');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    logger.error(`MFA verify error: ${error.message}`);
    next(error);
  }
};

exports.refreshToken = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    const result = await authService.refreshToken(refreshToken, req);
    return sendSuccess(res, result, 'Token refreshed');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    logger.error(`Token refresh error: ${error.message}`);
    next(error);
  }
};

exports.getProfile = async (req, res, next) => {
  try {
    const profile = await authService.getProfile(req.user.id);
    return sendSuccess(res, profile, 'Profile retrieved');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    next(error);
  }
};

exports.updateProfile = async (req, res, next) => {
  try {
    const profile = await authService.updateProfile(req.user.id, req.body, req);
    return sendSuccess(res, profile, 'Profile updated');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    next(error);
  }
};

exports.changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return sendError(res, 'Current and new password required', 400);
    }
    if (newPassword.length < 8) {
      return sendError(res, 'New password must be at least 8 characters', 400);
    }
    await authService.changePassword(req.user.id, currentPassword, newPassword, req);
    return sendSuccess(res, null, 'Password changed successfully');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    next(error);
  }
};

/**
 * Report which sign-in methods this deployment can actually serve.
 *
 * `firebase` is true ONLY when the Admin SDK is initialised, because only then
 * can the server verify an idToken. The frontend must not infer this from its
 * own public web key: a build with the public key but no Admin SDK previously
 * routed every registration and email sign-in into a path that could only fail,
 * and the person was shown a generic "try again" with no way out.
 *
 * The response carries capabilities only — no configuration value, no key, no
 * service-account material, and nothing about any account.
 */
exports.getAuthConfig = async (req, res, next) => {
  try {
    const { getFirebaseApp } = require('../config/firebase');
    const firebase = Boolean(getFirebaseApp());

    return sendSuccess(res, {
      // Password sign-in is served by this API itself, so it is always on.
      password: true,
      // Mobile-number sign-in is served by this API (WOMEN_USER lookup).
      mobile: true,
      // Firebase idToken verification, for accounts Firebase owns.
      firebase,
    });
  } catch (error) {
    next(error);
  }
};
