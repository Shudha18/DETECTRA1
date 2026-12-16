/**
 * The global 401/403 interceptor must not hijack a sign-in attempt.
 *
 * THE BUG THIS LOCKS DOWN: the interceptor treated every 401 as an expired
 * session — it cleared localStorage and hard-set `window.location.href` to
 * `/login`. But the sign-in endpoints answer "wrong password" with 401 ON
 * PURPOSE, and the sign-in screen has to show that message to the person who
 * typed it. The result was that a woman who mistyped her password was silently
 * thrown out of the safety product and dropped into the staff product chooser,
 * her actual error never rendered, in front of the one screen where clarity
 * matters most.
 *
 * A failed sign-in must move her nowhere. A genuinely expired session must still
 * land somewhere sensible.
 */

import api from '../api';

// The interceptor re-throws so callers can read the status themselves, so every
// invocation has to tolerate (and swallow) that rejection.
const fire = (status, url) =>
  api.interceptors.response.handlers[0]
    .rejected({ response: { status, data: { message: 'nope' } }, config: { url } })
    .catch(() => {});

let originalHref;

beforeEach(() => {
  // jsdom refuses to navigate, so the setter is replaced with a recorder.
  originalHref = window.location.href;
  delete window.location;
  window.location = {
    // Neutral starting point; tests that care about the starting route set it
    // themselves, because "am I already there?" is part of the behaviour.
    pathname: '/women-safety/home',
    href: '',
    assign: jest.fn(),
    replace: jest.fn(),
  };
  localStorage.clear();
});

afterEach(() => {
  window.location = { pathname: '/login', href: originalHref };
});

describe('1. a rejected sign-in stays on the sign-in screen', () => {
  test('a wrong Women Safety password does NOT navigate away', async () => {
    window.location.pathname = '/women-safety/login';
    await fire(401, '/auth/women-safety/login');
    expect(window.location.href).toBe('');
    // It must not destroy a session that was never established either.
    expect(localStorage.getItem('token')).toBeNull();
  });

  test('the same holds for the internal login and for registration', async () => {
    window.location.pathname = '/internal-login';
    for (const url of [
      '/auth/login',
      '/auth/firebase-login',
      '/auth/women-safety/firebase-login',
      '/auth/register',
      '/auth/women-safety/register',
    ]) {
      // eslint-disable-next-line no-await-in-loop
      await fire(401, url);
      // eslint-disable-next-line no-await-in-loop
      expect(window.location.href).toBe('');
    }
  });

  test('a 403 on a sign-in attempt is also not a page navigation', async () => {
    window.location.pathname = '/women-safety/login';
    await fire(403, '/auth/women-safety/login');
    expect(window.location.href).toBe('');
  });
});

describe('2. a genuinely expired session is still handled', () => {
  test('a 401 on an ordinary endpoint clears the stale session', async () => {
    localStorage.setItem('token', 'stale');
    localStorage.setItem('user', JSON.stringify({ role: 'INVESTIGATION_OFFICER' }));

    await fire(401, '/safety-profile/my-movement');

    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
    expect(window.location.href).toBe('/login');
  });

  test('a 403 on an ordinary endpoint goes to the forbidden page', async () => {
    await fire(403, '/cases');
    expect(window.location.href).toBe('/forbidden');
  });

  test('a refused internal route ends at /forbidden, never at a staff sign-in', async () => {
    window.location.pathname = '/women-safety/journey';
    await fire(403, '/cases');
    // /forbidden is a neutral "no access" page: it leaks nothing about the
    // internal module and never looks like a place to sign in.
    expect(window.location.href).toBe('/forbidden');
  });

  test('an expired WOMEN_USER session returns to the SAFETY sign-in, not staff', async () => {
    window.location.pathname = '/women-safety/journey';
    localStorage.setItem('token', 'stale');
    localStorage.setItem('user', JSON.stringify({ role: 'WOMEN_USER' }));
    await fire(401, '/safety-profile/my-movement');

    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
    expect(window.location.href).toBe('/women-safety/login');
  });

  test('an expired staff session returns to the staff sign-in', async () => {
    window.location.pathname = '/cases';
    localStorage.setItem('token', 'stale');
    localStorage.setItem('user', JSON.stringify({ role: 'INVESTIGATION_OFFICER' }));
    await fire(401, '/cases');
    expect(window.location.href).toBe('/login');
  });

  test('a corrupt stored user does not crash the interceptor', async () => {
    window.location.pathname = '/women-safety/journey';
    localStorage.setItem('user', '{not json');
    await expect(fire(401, '/safety-profile/my-movement')).resolves.toBeUndefined();
    expect(window.location.href).toBe('/login');
  });

  test('a woman already on the safety sign-in is not reloaded', async () => {
    localStorage.setItem('user', JSON.stringify({ role: 'WOMEN_USER' }));
    window.location.pathname = '/women-safety/login';
    await fire(401, '/safety-profile/my-movement');
    expect(window.location.href).toBe('');
  });
});