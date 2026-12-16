const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validator');
const { registerSchema, loginSchema, womenSafetyRegisterSchema, womenSafetyLoginSchema } = require('../utils/validators');
const { authLimiter } = require('../middleware/rateLimiter');

router.post('/register', validate(registerSchema), authController.register);
// Which sign-in methods this deployment can actually serve right now.
//
// The frontend used to GUESS this from its own REACT_APP_FIREBASE_API_KEY, which
// is only the public web key. That guess is wrong in both directions: the key
// can be present while the Admin SDK is absent (every Firebase sign-in then
// fails with a 500), and it can be absent while the Admin SDK works. The server
// is the only side that knows whether it can verify a Firebase token, so the
// server answers. Public by design: it reveals capabilities, never identities.
router.get('/config', authController.getAuthConfig);
// First-time Women Safety registration. Rate limited like login (keyed on the
// submitted email) so the public entry point cannot be used to mass-create
// accounts. Can only ever create a WOMEN_USER.
router.post('/women-safety/register', authLimiter, validate(womenSafetyRegisterSchema), authController.registerWomenSafety);
// Women Safety sign-in: the second, separate ENTRY POINT into the same auth
// architecture. Accepts a mobile number or an email, and refuses any account
// that is not a WOMEN_USER. Rate limited identically to /login.
router.post('/women-safety/login', authLimiter, validate(womenSafetyLoginSchema), authController.loginWomenSafety);
router.post('/login', authLimiter, validate(loginSchema), authController.login);
router.post(
  '/women-safety/firebase-login',
  authLimiter,
  authController.womenSafetyFirebaseLogin
);
router.post('/firebase-login', authLimiter, authController.firebaseLogin);
router.post('/logout', authenticate, authController.logout);
router.post('/mfa/enable', authenticate, authController.enableMFA);
router.post('/mfa/verify', authLimiter, authenticate, authController.verifyMFA);
router.post('/refresh-token', authLimiter, authController.refreshToken);
router.get('/profile', authenticate, authController.getProfile);
router.put('/profile', authenticate, authController.updateProfile);
router.put('/change-password', authenticate, authController.changePassword);

module.exports = router;
