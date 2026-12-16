const { initializeApp, cert } = require('firebase-admin/app');
const logger = require('../utils/logger');

let firebaseApp = null;

const initializeFirebase = () => {
  if (firebaseApp) return firebaseApp;

  const serviceAccountStr = process.env.FIREBASE_SERVICE_ACCOUNT;

  if (!serviceAccountStr) {
    logger.warn('FIREBASE_SERVICE_ACCOUNT not set. Firebase features disabled.');
    return null;
  }

  try {
    const serviceAccount = JSON.parse(serviceAccountStr);

    firebaseApp = initializeApp({
      credential: cert(serviceAccount),
    });

    logger.info('Firebase Admin SDK initialized');
    return firebaseApp;

  } catch (error) {
    logger.error(`Firebase initialization error: ${error.message}`);
    return null;
  }
};

module.exports = {
  initializeFirebase,
  getFirebaseApp: () => firebaseApp
};
