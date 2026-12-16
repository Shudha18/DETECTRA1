/**
 * The server, not the bundle, decides whether Firebase is usable.
 *
 * The bug: auth.service.js used to branch on REACT_APP_FIREBASE_API_KEY. That
 * is the PUBLIC web key — it ships inside the bundle for anyone to read, and it
 * proves only that a Firebase project exists, never that this server can verify
 * a token. When a build had the key and the backend had no FIREBASE_SERVICE_
 * ACCOUNT, registration and email sign-in took a path that could only fail with
 * a 500, and the woman was told to "please try again" as though it were her
 * input.
 *
 * These tests pin the corrected rule from both sides.
 */

import api from '../api';
import {
  getAuthCapabilities,
  firebaseUsable,
  primeAuthCapabilities,
  resetAuthCapabilities,
  peekAuthCapabilities,
} from '../authCapabilities';

jest.mock('../api', () => ({ get: jest.fn() }));

const PUBLIC_KEY = process.env.REACT_APP_FIREBASE_API_KEY;
const setKey = (value) => {
  process.env.REACT_APP_FIREBASE_API_KEY = value;
};

const serverSays = (data) => api.get.mockResolvedValue({ data: { data } });

beforeEach(() => {
  resetAuthCapabilities();
  api.get.mockReset();
  setKey(PUBLIC_KEY);
});

afterAll(() => setKey(PUBLIC_KEY));

describe('1. the server answer is what counts', () => {
  test('Firebase is used when the server can verify a token and this bundle has a key', async () => {
    setKey('real-public-key');
    serverSays({ password: true, mobile: true, firebase: true });

    expect(await firebaseUsable()).toBe(true);
  });

  test('a public key alone does NOT enable Firebase — this was the bug', async () => {
    setKey('real-public-key');
    serverSays({ password: true, mobile: true, firebase: false });

    expect(await firebaseUsable()).toBe(false);
    // ...and the decision came from the server, not from the key.
    expect(api.get).toHaveBeenCalledWith('/auth/config');
  });

  test('a server that can verify tokens is ignored when this bundle has no key', async () => {
    setKey('');
    serverSays({ password: true, mobile: true, firebase: true });

    // Nothing in this build can obtain an idToken, so the server's yes is
    // unusable. The client half of the AND still matters.
    expect(await firebaseUsable()).toBe(false);
  });

  test('the placeholder key counts as no key at all', async () => {
    setKey('YOUR_API_KEY');
    serverSays({ password: true, mobile: true, firebase: true });

    expect(await firebaseUsable()).toBe(false);
  });
});

describe('2. an unreachable capability endpoint assumes native, never guesses', () => {
  test('falls back to the path that needs no extra configuration', async () => {
    setKey('real-public-key');
    api.get.mockRejectedValue(new Error('network down'));

    expect(await firebaseUsable()).toBe(false);
  });

  test('the fallback is safe because both endpoints live on the same server', async () => {
    // /auth/config and the login endpoints are served by the same API, so this
    // branch only engages when nothing would have worked anyway.
    api.get.mockRejectedValue(new Error('network down'));

    const capabilities = await getAuthCapabilities();
    expect(capabilities).toEqual({ password: true, mobile: true, firebase: false });
  });

  test('a failure does not throw into the sign-in flow', async () => {
    api.get.mockRejectedValue(new Error('network down'));

    await expect(getAuthCapabilities()).resolves.toBeDefined();
  });
});

describe('3. the answer is fetched once and shared', () => {
  test('repeated calls reuse one request', async () => {
    serverSays({ password: true, mobile: true, firebase: true });

    await Promise.all([getAuthCapabilities(), getAuthCapabilities(), getAuthCapabilities()]);

    expect(api.get).toHaveBeenCalledTimes(1);
  });

  test('a later call is served from cache without asking again', async () => {
    serverSays({ password: true, mobile: true, firebase: true });
    await getAuthCapabilities();
    await getAuthCapabilities();

    expect(api.get).toHaveBeenCalledTimes(1);
  });

  test('refresh deliberately re-asks', async () => {
    serverSays({ password: true, mobile: true, firebase: false });
    await getAuthCapabilities();

    serverSays({ password: true, mobile: true, firebase: true });
    const refreshed = await getAuthCapabilities({ refresh: true });

    expect(api.get).toHaveBeenCalledTimes(2);
    expect(refreshed.firebase).toBe(true);
  });
});

describe('4. a missing or odd answer is read conservatively', () => {
  test('an empty body does not grant Firebase', async () => {
    serverSays(undefined);
    expect((await getAuthCapabilities()).firebase).toBe(false);
  });

  test('a truthy non-boolean does not grant Firebase', async () => {
    serverSays({ firebase: 'yes' });
    expect((await getAuthCapabilities()).firebase).toBe(false);
  });

  test('password and mobile default to available unless refused', async () => {
    serverSays({ firebase: false });
    const capabilities = await getAuthCapabilities();

    expect(capabilities.password).toBe(true);
    expect(capabilities.mobile).toBe(true);
  });
});

describe('5. helpers', () => {
  test('prime seeds the cache without a request', async () => {
    primeAuthCapabilities({ firebase: true });

    expect(peekAuthCapabilities().firebase).toBe(true);
    expect(api.get).not.toHaveBeenCalled();
  });

  test('peek reports nothing before the first fetch', () => {
    expect(peekAuthCapabilities()).toBeNull();
  });

  test('reset forgets the cached answer', async () => {
    primeAuthCapabilities({ firebase: true });
    resetAuthCapabilities();

    expect(peekAuthCapabilities()).toBeNull();
  });
});
describe('6. a client that throws synchronously cannot break sign-in', () => {
  test('a synchronous throw from the api is treated as "no answer"', async () => {
    // A stripped or misconfigured adapter throws before any promise exists, so
    // there is nothing for a plain .catch() to attach to. Sign-in must survive.
    api.get.mockImplementation(() => {
      throw new Error('api.get is not a function');
    });

    await expect(getAuthCapabilities()).resolves.toEqual({
      password: true,
      mobile: true,
      firebase: false,
    });
  });

  test('and the throw cannot escape into the caller that asked', async () => {
    api.get.mockImplementation(() => {
      throw new Error('adapter exploded');
    });

    await expect(firebaseUsable()).resolves.toBe(false);
  });
});
