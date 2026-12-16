/**
 * GET /auth/config — the server states which sign-in methods it can serve.
 *
 * WHY THIS EXISTS
 * ---------------
 * The frontend previously decided whether to use Firebase by looking at its own
 * REACT_APP_FIREBASE_API_KEY. That value is the PUBLIC web key: it says
 * "Firebase exists", never "this server can verify a token". The two came apart
 * in a real deployment, and when they did, a woman registering an account got a
 * 500 and a generic "please try again" — with no way to tell that the problem
 * was server configuration rather than anything she did.
 *
 * So the server answers instead of being guessed at. These tests pin the two
 * things that matter: the answer must reflect the ADMIN SDK (not env strings
 * lying around), and it must never leak how Firebase is configured.
 */

const request = require('supertest');
const express = require('express');

jest.mock('../src/config/firebase', () => ({
  getFirebaseApp: jest.fn(),
}));

const { getFirebaseApp } = require('../src/config/firebase');
const authController = require('../src/controllers/auth.controller');

function app() {
  const a = express();
  a.use(express.json());
  a.get('/auth/config', authController.getAuthConfig);
  return a;
}

describe('GET /auth/config', () => {
  beforeEach(() => jest.clearAllMocks());

  test('reports Firebase unavailable when the Admin SDK is not initialised', async () => {
    getFirebaseApp.mockReturnValue(null);

    const res = await request(app()).get('/auth/config');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.firebase).toBe(false);
  });

  test('reports Firebase available when the Admin SDK IS initialised', async () => {
    getFirebaseApp.mockReturnValue({ name: '[DEFAULT]' });

    const res = await request(app()).get('/auth/config');

    expect(res.status).toBe(200);
    expect(res.body.data.firebase).toBe(true);
  });

  test('password and mobile sign-in are always offered, because this API serves them', async () => {
    getFirebaseApp.mockReturnValue(null);

    const res = await request(app()).get('/auth/config');

    expect(res.body.data.password).toBe(true);
    expect(res.body.data.mobile).toBe(true);
  });

  test('needs no authentication — a person must be able to learn this before signing in', async () => {
    getFirebaseApp.mockReturnValue({});

    const res = await request(app()).get('/auth/config');

    expect(res.status).toBe(200);
  });

  test('leaks no key, no service account and no credential material', async () => {
    getFirebaseApp.mockReturnValue({ name: '[DEFAULT]', options: { credential: 'SECRET' } });

    const res = await request(app()).get('/auth/config');
    const serialised = JSON.stringify(res.body);

    expect(serialised).not.toContain('SECRET');
    expect(serialised).not.toMatch(/apiKey|private_key|privateKey|serviceAccount|projectId|credential/i);
  });

  test('describes only capabilities — nothing about any account', async () => {
    getFirebaseApp.mockReturnValue({});

    const res = await request(app()).get('/auth/config');

    expect(Object.keys(res.body.data).sort()).toEqual(['firebase', 'mobile', 'password']);
  });
});