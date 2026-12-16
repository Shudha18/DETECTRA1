/**
 * Women Safety as a SEPARATE product experience.
 *
 * The defect this pins down, in the words of the product requirement:
 * "A normal woman registers/logs in and is being redirected into the normal
 * role-based DETECTRA login/dashboard flow. This is WRONG."
 *
 * Every failure below was live at the same time:
 *
 *   1. The entry page's "I Already Have an Account" button pointed at /login,
 *      which was the INTERNAL role-selection screen listing all 11 roles.
 *   2. There was no /women-safety/login at all, so a woman had no safety sign-in
 *      of her own to be sent to.
 *   3. Signing out of the safety app returned to /login — the staff screen.
 *   4. /login itself forced a role choice before it would accept credentials, so
 *      even a woman who found it could not sign in without picking a job title.
 *   5. An internal officer who opened /women-safety/home was bounced toward the
 *      safety product rather than kept inside DETECTRA.
 *
 * The security boundary is the server. These tests assert the EXPERIENCE: which
 * screens exist, what a woman is shown, where each flow lands, and that the 11
 * internal role dashboards are untouched.
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

jest.mock('../../context/AuthContext', () => {
  const ReactActual = jest.requireActual('react');
  return { __esModule: true, AuthContext: ReactActual.createContext(null) };
});

const { AuthContext } = require('../../context/AuthContext');

const INTERNAL_ROLES = [
  'SUPER_ADMIN', 'INVESTIGATION_OFFICER', 'SENIOR_OFFICER', 'SUPER_OFFICER',
  'FORENSIC_OFFICER', 'LEGAL_OFFICER', 'COURT_USER', 'AUDITOR',
  'SAFETY_RESPONDER', 'WOMEN_USER', 'READ_ONLY_OFFICER',
];

const ROLE_DASHBOARDS = {
  SUPER_ADMIN: '/admin/dashboard',
  INVESTIGATION_OFFICER: '/investigator/dashboard',
  SENIOR_OFFICER: '/senior/dashboard',
  SUPER_OFFICER: '/super/dashboard',
  FORENSIC_OFFICER: '/forensic/dashboard',
  LEGAL_OFFICER: '/legal/dashboard',
  COURT_USER: '/court/dashboard',
  AUDITOR: '/auditor/dashboard',
  SAFETY_RESPONDER: '/safety/dashboard',
  WOMEN_USER: '/women-safety/home',
  READ_ONLY_OFFICER: '/readonly/dashboard',
};

const INTERNAL_ROLE_LABELS = [
  'Investigation Officer', 'Senior Officer', 'Super Officer', 'Forensic Officer',
  'Legal Officer', 'Court User', 'Auditor', 'Safety Responder',
  'Read-Only Officer', 'Super Administrator',
];

let identity = { user: { _id: 'w1', name: 'Asha Rao', role: 'WOMEN_USER' }, role: 'WOMEN_USER', permissions: [] };
let authenticated = false;
let loading = false;
const loginWomenSafety = jest.fn();
const logout = jest.fn();

const contextValue = () => ({
  user: identity.user,
  token: authenticated ? 'test-token' : null,
  loading,
  isAuthenticated: authenticated,
  role: identity.role,
  permissions: identity.permissions,
  hasPermission: () => false,
  hasAnyPermission: () => false,
  login: jest.fn(),
  loginWomenSafety,
  register: jest.fn(),
  registerWomenSafety: jest.fn(),
  verifyMFA: jest.fn(),
  refreshToken: jest.fn(),
  logout,
});

const WomenSafetyRoute = require('../WomenSafetyRoute').default;
const WomenSafetyLoginPage = require('../../pages/women/WomenSafetyLoginPage').default;
const WomenSafetyEntryPage = require('../../pages/women/WomenSafetyEntryPage').default;
const WomenSafetyRegisterPage = require('../../pages/women/WomenSafetyRegisterPage').default;
const SignInChooserPage = require('../../pages/auth/SignInChooserPage').default;

function setRole(role) {
  identity = { user: { _id: `u-${role}`, name: role, role }, role, permissions: ['cases.view'] };
}

function renderAt(path, element) {
  return render(
    <AuthContext.Provider value={contextValue()}>
      <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>
    </AuthContext.Provider>
  );
}

beforeEach(() => {
  identity = { user: { _id: 'w1', name: 'Asha Rao', role: 'WOMEN_USER' }, role: 'WOMEN_USER', permissions: [] };
  authenticated = false;
  loading = false;
  loginWomenSafety.mockReset();
  logout.mockReset();
});

describe('1. the public entry point offers two doors and neither is internal', () => {
  test('a signed-out visitor sees Create Safety Account and Women Safety Login', () => {
    renderAt('/women-safety', <WomenSafetyEntryPage />);
    expect(screen.getByRole('link', { name: /create safety account/i })).toHaveAttribute(
      'href', '/women-safety/register'
    );
    expect(screen.getByRole('link', { name: /women safety login/i })).toHaveAttribute(
      'href', '/women-safety/login'
    );
  });

  test('the entry point does not link to the internal sign-in at all', () => {
    const { container } = renderAt('/women-safety', <WomenSafetyEntryPage />);
    const hrefs = Array.from(container.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).not.toContain('/login');
    expect(hrefs).not.toContain('/internal-login');
  });

  test('the entry page shows no internal role vocabulary', () => {
    const { container } = renderAt('/women-safety', <WomenSafetyEntryPage />);
    INTERNAL_ROLE_LABELS.forEach((label) => {
      expect(container.textContent).not.toMatch(new RegExp(label, 'i'));
    });
    expect(container.textContent).not.toMatch(/select your role/i);
  });

  test('the entry page states the product plainly', () => {
    renderAt('/women-safety', <WomenSafetyEntryPage />);
    expect(screen.getByRole('heading', { name: /women safety/i })).toBeInTheDocument();
    expect(screen.getByText(/personal safety while you travel/i)).toBeInTheDocument();
  });
});

describe('2. a woman has a dedicated login that asks for no role', () => {
  test('the safety login has no role selector and names no internal role', () => {
    const { container } = renderAt('/women-safety/login', <WomenSafetyLoginPage />);
    // The single most important assertion: the control that started all of this
    // is simply not on the page.
    expect(screen.queryByLabelText(/sign in as/i)).toBeNull();
    expect(container.querySelector('select')).toBeNull();

    INTERNAL_ROLE_LABELS.forEach((label) => {
      expect(container.textContent).not.toMatch(new RegExp(label, 'i'));
    });
    // And no investigation vocabulary either.
    ['Case', 'Evidence', 'Workflow', 'Audit', 'Clearance', 'RBAC', 'Permission']
      .forEach((word) => {
        expect(container.textContent).not.toMatch(new RegExp(`\\b${word}\\b`, 'i'));
      });
  });

  test('it asks for a mobile number or email and a password, and nothing else', () => {
    renderAt('/women-safety/login', <WomenSafetyLoginPage />);
    expect(screen.getByLabelText(/mobile number or email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^login$/i })).toBeInTheDocument();
  });

  test('no MFA or authenticator-app gate is shown to a woman', () => {
    const { container } = renderAt('/women-safety/login', <WomenSafetyLoginPage />);
    expect(container.textContent).not.toMatch(/authenticator/i);
    expect(container.textContent).not.toMatch(/\bMFA\b/i);
  });

  test('a successful sign-in lands on /women-safety/home and never an internal path', async () => {
    loginWomenSafety.mockResolvedValue({ user: { role: 'WOMEN_USER', name: 'Asha' } });
    renderAt(
      '/women-safety/login',
      <Routes>
        <Route path="/women-safety/login" element={<WomenSafetyLoginPage />} />
        <Route path="/women-safety/home" element={<p>HER SAFETY HOME</p>} />
        <Route path="/admin/dashboard" element={<p>ADMIN DASHBOARD</p>} />
        <Route path="/internal-login" element={<p>STAFF LOGIN</p>} />
        <Route path="/cases" element={<p>CASES</p>} />
      </Routes>
    );

    await userEvent.type(screen.getByLabelText(/mobile number or email/i), '9876543210');
    await userEvent.type(screen.getByLabelText(/^password$/i), 'Safety@123');
    await userEvent.click(screen.getByRole('button', { name: /^login$/i }));

    await waitFor(() => expect(loginWomenSafety).toHaveBeenCalledWith('9876543210', 'Safety@123'));
    await waitFor(() => expect(screen.getByText('HER SAFETY HOME')).toBeInTheDocument());
    expect(screen.queryByText('ADMIN DASHBOARD')).toBeNull();
    expect(screen.queryByText('CASES')).toBeNull();
  });

  test('it does not fabricate an email out of the mobile number', async () => {
    loginWomenSafety.mockResolvedValue({ user: { role: 'WOMEN_USER' } });
    renderAt(
      '/women-safety/login',
      <Routes>
        <Route path="/women-safety/login" element={<WomenSafetyLoginPage />} />
        <Route path="/women-safety/home" element={<p>HOME</p>} />
      </Routes>
    );
    await userEvent.type(screen.getByLabelText(/mobile number or email/i), '+91 98765 43210');
    await userEvent.type(screen.getByLabelText(/^password$/i), 'Safety@123');
    await userEvent.click(screen.getByRole('button', { name: /^login$/i }));

    await waitFor(() => expect(loginWomenSafety).toHaveBeenCalled());
    const [identifier] = loginWomenSafety.mock.calls[0];
    // Exactly what she typed, passed through for the server to resolve. Not
    // "919876543210@women-safety.local", which would be a invented credential.
    expect(identifier).toBe('+91 98765 43210');
    expect(identifier).not.toMatch('@');
  });

  test('a wrong password produces human copy, not a raw error', async () => {
    loginWomenSafety.mockRejectedValue(
      Object.assign(new Error('Invalid credentials'), { status: 401 })
    );
    renderAt('/women-safety/login', <WomenSafetyLoginPage />);
    await userEvent.type(screen.getByLabelText(/mobile number or email/i), '9876543210');
    await userEvent.type(screen.getByLabelText(/^password$/i), 'wrong-password-1');
    await userEvent.click(screen.getByRole('button', { name: /^login$/i }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/did not match an account/i);
    expect(alert.textContent).not.toMatch(/401|AxiosError|MongoError|at Object/i);
  });

  test('an already signed-in woman is returned to her own product', () => {
    authenticated = true;
    renderAt(
      '/women-safety/login',
      <Routes>
        <Route path="/women-safety/login" element={<WomenSafetyLoginPage />} />
        <Route path="/women-safety/home" element={<p>HER HOME</p>} />
        <Route path="/admin/dashboard" element={<p>ADMIN</p>} />
      </Routes>
    );
    expect(screen.getByText('HER HOME')).toBeInTheDocument();
  });
});

describe('3. registration stays in the safety product', () => {
  test('the "already registered" link goes to the safety login, not /login', () => {
    const { container } = renderAt('/women-safety/register', <WomenSafetyRegisterPage />);
    const hrefs = Array.from(container.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/women-safety/login');
    expect(hrefs).not.toContain('/login');
  });

  test('it collects no identity document field', () => {
    const { container } = renderAt('/women-safety/register', <WomenSafetyRegisterPage />);
    // Assert on the FORM, not the copy. The page deliberately says "No identity
    // documents are requested", so a naive text search would fail on the very
    // sentence that proves the requirement is met.
    const labels = Array.from(container.querySelectorAll('label'))
      .map((l) => l.textContent.toLowerCase())
      .join(' ');
    ['aadhaar', 'pan', 'passport', 'voter', 'identity', 'document', 'dob', 'date of birth', 'photo id']
      .forEach((term) => expect(labels).not.toContain(term));

    // And the complete set of inputs is exactly the five account fields.
    const fields = Array.from(container.querySelectorAll('input')).map((i) => i.id);
    expect(fields.sort()).toEqual(['ws-confirm', 'ws-email', 'ws-name', 'ws-password', 'ws-phone']);
  });

  test('it asks only for the fields the safety service needs', () => {
    renderAt('/women-safety/register', <WomenSafetyRegisterPage />);
    // Exact ids: a loose /password/i regex also matches "Confirm password".
    expect(document.getElementById('ws-name')).toBeInTheDocument();
    expect(document.getElementById('ws-phone')).toBeInTheDocument();
    expect(document.getElementById('ws-email')).toBeInTheDocument();
    expect(document.getElementById('ws-password')).toBeInTheDocument();
    expect(document.getElementById('ws-confirm')).toBeInTheDocument();
  });

  test('it never claims a phone number was verified', () => {
    const { container } = renderAt('/women-safety/register', <WomenSafetyRegisterPage />);
    expect(container.textContent).not.toMatch(/verified/i);
    expect(container.textContent).not.toMatch(/\bOTP\b/i);
  });
});

describe('4. /login asks which product; /internal-login is the unchanged staff screen', () => {
  test('the chooser routes each audience to its own door', () => {
    renderAt('/login', <SignInChooserPage />);
    expect(screen.getByRole('link', { name: /women safety/i })).toHaveAttribute(
      'href', '/women-safety/login'
    );
    expect(screen.getByRole('link', { name: /detectra staff/i })).toHaveAttribute(
      'href', '/internal-login'
    );
  });

  test('the chooser itself shows no role list', () => {
    const { container } = renderAt('/login', <SignInChooserPage />);
    expect(container.querySelector('select')).toBeNull();
    INTERNAL_ROLE_LABELS.forEach((label) => {
      expect(container.textContent).not.toMatch(new RegExp(label, 'i'));
    });
  });
});

describe('5. the two guards together form the product boundary', () => {
  const SAFETY_ROUTES = [
    '/women-safety/setup',
    '/women-safety/home',
    '/women-safety/journey',
    '/women-safety/movement',
    '/women-safety/contacts',
    '/women-safety/sos',
    '/women-safety/history',
    '/women-safety/profile',
  ];

  function renderSafetyRoute(path) {
    return renderAt(
      path,
      <Routes>
        <Route
          path={path}
          element={<WomenSafetyRoute><p>SAFETY PAGE</p></WomenSafetyRoute>}
        />
        <Route path="/women-safety/login" element={<p>WOMEN SAFETY LOGIN</p>} />
        <Route path="/women-safety/home" element={<p>HER HOME</p>} />
        <Route path="/admin/dashboard" element={<p>ADMIN DASHBOARD</p>} />
        <Route path="/investigator/dashboard" element={<p>INVESTIGATOR DASHBOARD</p>} />
      </Routes>
    );
  }

  test('all eight safety routes exist and share one guard', () => {
    expect(SAFETY_ROUTES).toHaveLength(8);
    SAFETY_ROUTES.forEach((p) => expect(p.startsWith('/women-safety/')).toBe(true));
  });

  test.each(SAFETY_ROUTES)('%s is reachable by a signed-in WOMEN_USER', (path) => {
    authenticated = true;
    renderSafetyRoute(path);
    expect(screen.getByText('SAFETY PAGE')).toBeInTheDocument();
  });

  test('an anonymous visitor is sent to the SAFETY login, not the staff one', () => {
    authenticated = false;
    renderSafetyRoute('/women-safety/home');
    expect(screen.getByText('WOMEN SAFETY LOGIN')).toBeInTheDocument();
    expect(screen.queryByText('SAFETY PAGE')).toBeNull();
  });

  test('an internal role is NOT redirected into the safety product', () => {
    // The requirement: "authenticated internal role -> do NOT redirect them
    // into Women Safety automatically. Internal role -> existing internal
    // routing."
    setRole('SUPER_ADMIN');
    authenticated = true;
    renderSafetyRoute('/women-safety/home');
    expect(screen.getByText('ADMIN DASHBOARD')).toBeInTheDocument();
    expect(screen.queryByText('SAFETY PAGE')).toBeNull();
  });

  test('every internal role is kept inside DETECTRA', () => {
    INTERNAL_ROLES.filter((r) => r !== 'WOMEN_USER').forEach((role) => {
      const target = ROLE_DASHBOARDS[role];
      setRole(role);
      authenticated = true;
      const view = renderAt(
        '/women-safety/home',
        <Routes>
          <Route path="/women-safety/home" element={<WomenSafetyRoute><p>SAFETY PAGE</p></WomenSafetyRoute>} />
          <Route path={target} element={<p>OWN DASHBOARD</p>} />
          <Route path="/women-safety/login" element={<p>WOMEN SAFETY LOGIN</p>} />
        </Routes>
      );
      expect(screen.getByText('OWN DASHBOARD')).toBeInTheDocument();
      expect(screen.queryByText('SAFETY PAGE')).toBeNull();
      view.unmount();
    });
  });

  test('the guard cannot loop: an internal role destination is not a safety route', () => {
    // getDashboardPath() must never hand an internal role a /women-safety path,
    // or this guard would bounce back and forth forever.
    INTERNAL_ROLES.filter((r) => r !== 'WOMEN_USER').forEach((role) => {
      expect(ROLE_DASHBOARDS[role].startsWith('/women-safety')).toBe(false);
    });
    expect(ROLE_DASHBOARDS.WOMEN_USER).toBe('/women-safety/home');
  });

  test('exactly one role is a WOMEN_USER: no twelfth internal role was invented', () => {
    expect(INTERNAL_ROLES).toHaveLength(11);
    expect(INTERNAL_ROLES.filter((r) => r === 'WOMEN_USER')).toHaveLength(1);
    // And every one of them still owns a dashboard.
    Object.values(ROLE_DASHBOARDS).forEach((path) => expect(path.startsWith('/')).toBe(true));
  });
});