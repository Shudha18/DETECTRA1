/**
 * WOMEN_USER navigation and routing boundary.
 *
 * A survivor signing in to DETECTRA must never be able to reach, or even see a
 * link to, the agency's internal investigation tooling. The specific failures
 * this pins down, all of which happened at once before:
 *
 *   - getDashboardPath() sent WOMEN_USER to /women/dashboard, which renders
 *     WomenUserDashboard: role manuals, AI corpus search, the workflow chain.
 *   - /demo-guide was gated on ALL_ROLES, so every internal process document was
 *     open to any signed-in account.
 *   - /women/dashboard was gated on ['SUPER_ADMIN', 'WOMEN_USER'], putting the
 *     internal console on her login path.
 *   - Every module route was a plain <ProtectedRoute permissions={...}>. Since
 *     she holds none of those permissions she got /forbidden, a page written in
 *     internal RBAC language that points at a dashboard she does not have.
 *
 * The security boundary is the server (denyWomenUser). These tests are about
 * not showing her a dead end and not handing her an internal UI, and they
 * assert the *absence* of internal navigation, which is the part a permission
 * list cannot express.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

// A real React context carrying a test identity, so the REAL useAuth hook runs.
// Mocking the hook instead would let a broken dashboard map pass, which is the
// exact regression these tests exist to catch.
jest.mock('../../context/AuthContext', () => {
  const ReactActual = jest.requireActual('react');
  return { __esModule: true, AuthContext: ReactActual.createContext(null) };
});

const { AuthContext } = require('../../context/AuthContext');

const IDENTITY = {
  WOMEN_USER: {
    user: { _id: 'w1', name: 'Asha Rao', role: 'WOMEN_USER' },
    role: 'WOMEN_USER',
    permissions: ['safety.emergency_trigger', 'safety.emergency_contacts', 'safety.journey_track'],
  },
  SAFETY_RESPONDER: {
    user: { _id: 'r1', name: 'Ravi Kumar', role: 'SAFETY_RESPONDER' },
    role: 'SAFETY_RESPONDER',
    permissions: ['safety.view', 'safety.emergency_view', 'cases.view'],
  },
  LEGAL_OFFICER: {
    user: { _id: 'l1', name: 'Legal', role: 'LEGAL_OFFICER' },
    role: 'LEGAL_OFFICER',
    permissions: [],
  },
};

// The remaining internal roles only need to exist for the "nobody else changed"
// assertion, so they share a builder.
['SUPER_ADMIN', 'INVESTIGATION_OFFICER', 'SENIOR_OFFICER', 'SUPER_OFFICER', 'FORENSIC_OFFICER', 'COURT_USER', 'AUDITOR', 'READ_ONLY_OFFICER']
  .forEach((role) => {
    IDENTITY[role] = {
      user: { _id: `i-${role}`, name: role, role },
      role,
      permissions: ['cases.view'],
    };
  });

let identity = IDENTITY.WOMEN_USER;
let authenticated = true;
let loading = false;
const logout = jest.fn();

// useAuth reads these off the context and expects them to be functions.
const contextValue = () => ({
  user: identity.user,
  token: 'test-token',
  loading,
  isAuthenticated: authenticated,
  role: identity.role,
  permissions: identity.permissions,
  hasPermission: (p) => identity.permissions.includes(p),
  hasAnyPermission: (ps) => ps.some((p) => identity.permissions.includes(p)),
  login: jest.fn(),
  loginWomenSafety: jest.fn(),
  register: jest.fn(),
  registerWomenSafety: jest.fn(),
  verifyMFA: jest.fn(),
  refreshToken: jest.fn(),
  logout,
});

const PersonalSafetyLayout = require('../../components/safety/PersonalSafetyLayout').default;
const InternalRoute = require('../../routes/InternalRoute').default;
const WomenSafetyPageShell = require('../../components/safety/WomenSafetyPageShell').default;
const { ThemeProvider } = require('../../context/ThemeContext');

// The real hook, imported after the context mock is in place.
const { useAuth } = (() => {
  const mod = require('../../hooks/useAuth');
  return { useAuth: mod.default };
})();

function setRole(role) {
  identity = IDENTITY[role];
}

function renderAt(path, element) {
  return render(
    <AuthContext.Provider value={contextValue()}>
      <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>
    </AuthContext.Provider>
  );
}

// getDashboardPath lives on the hook, so it has to be read inside a component.
function DashboardPath({ onValue }) {
  onValue(useAuth().getDashboardPath());
  return null;
}

function dashboardPathFor(role) {
  setRole(role);
  let value;
  render(
    <AuthContext.Provider value={contextValue()}>
      <MemoryRouter>
        <DashboardPath onValue={(v) => { value = v; }} />
      </MemoryRouter>
    </AuthContext.Provider>
  );
  return value;
}

beforeEach(() => {
  identity = IDENTITY.WOMEN_USER;
  authenticated = true;
  loading = false;
  logout.mockReset();
});

describe('1. where a WOMEN_USER lands', () => {
  test('getDashboardPath points at her own personal safety home', () => {
    expect(dashboardPathFor('WOMEN_USER')).toBe('/women-safety/home');
  });

  test('getDashboardPath never points a WOMEN_USER at an internal dashboard', () => {
    const path = dashboardPathFor('WOMEN_USER');
    // /women/dashboard renders the internal operations console.
    expect(path).not.toBe('/women/dashboard');
    // And nothing that belongs to the investigation side of the product.
    ['/cases', '/documents', '/workflow', '/evidence', '/audit', '/search', '/ai-analysis', '/admin/users']
      .forEach((p) => expect(path).not.toBe(p));
  });

  test('every other role keeps the dashboard it had', () => {
    const expected = {
      SUPER_ADMIN: '/admin/dashboard',
      INVESTIGATION_OFFICER: '/investigator/dashboard',
      SENIOR_OFFICER: '/senior/dashboard',
      SUPER_OFFICER: '/super/dashboard',
      FORENSIC_OFFICER: '/forensic/dashboard',
      LEGAL_OFFICER: '/legal/dashboard',
      COURT_USER: '/court/dashboard',
      AUDITOR: '/auditor/dashboard',
      SAFETY_RESPONDER: '/safety/dashboard',
      READ_ONLY_OFFICER: '/readonly/dashboard',
    };
    Object.entries(expected).forEach(([role, path]) => {
      expect(dashboardPathFor(role)).toBe(path);
    });
  });
});

describe('2. the personal safety layout shows nothing internal', () => {
  function renderLayout() {
    return renderAt('/women-safety/home', <PersonalSafetyLayout><p>content</p></PersonalSafetyLayout>);
  }

  test('offers exactly the seven personal safety destinations, and nothing else', () => {
    renderLayout();
    // The layout renders the same set in a desktop row and in two mobile rows,
    // so assert on the DISTINCT hrefs rather than on link counts.
    const hrefs = Array.from(document.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    const personal = [
      '/women-safety/home',
      '/women-safety/journey',
      '/women-safety/movement',
      '/women-safety/contacts',
      '/women-safety/sos',
      '/women-safety/history',
      '/women-safety/profile',
    ];
    personal.forEach((p) => expect(hrefs).toContain(p));
    // Nothing outside the safety product is a link target.
    hrefs.filter(Boolean).forEach((h) => expect(personal).toContain(h));
    // And no duplicates crept into the set.
    expect(new Set(hrefs).size).toBe(personal.length);
  });

  test('contains no internal module link at all', () => {
    const { container } = renderLayout();
    const html = container.innerHTML;
    ['/cases', '/documents', '/workflow', '/evidence', '/audit', '/security', '/sharing', '/search', '/ai-analysis', '/admin/users', '/demo-guide']
      .forEach((p) => {
        expect(html).not.toContain(`href="${p}"`);
      });
  });

  test('never renders the internal sidebar or the demo workflow guide', () => {
    const { container } = renderLayout();
    expect(container.textContent).not.toMatch(/Demo Workflow Guide/i);
    expect(container.textContent).not.toMatch(/Investigation/i);
    expect(container.textContent).not.toMatch(/Evidence\s*&\s*Audit/i);
    expect(container.textContent).not.toMatch(/Intelligence Search/i);
    expect(container.textContent).not.toMatch(/User Management/i);
    expect(container.textContent).not.toMatch(/Emergency Feed/i);
  });

  test('does not show her the internal role name', () => {
    const { container } = renderLayout();
    // A role badge invites the reading that she is a kind of agency employee.
    expect(container.textContent).not.toMatch(/WOMEN[_ ]USER/i);
  });

  test('does not link to the responder queue', () => {
    const { container } = renderLayout();
    // How many other women are in trouble is not hers to read.
    expect(container.innerHTML).not.toContain('href="/safety/emergency"');
    expect(container.innerHTML).not.toContain('href="/safety/dashboard"');
  });

  test('SOS is reachable and labelled as an action', () => {
    renderLayout();
    const sos = screen.getAllByRole('link', { name: /sos/i });
    expect(sos.length).toBeGreaterThan(0);
    expect(sos[0]).toHaveAttribute('href', '/women-safety/sos');
  });

  test('every mobile navigation target is large enough to hit with a thumb', () => {
    const { container } = renderLayout();
    const bars = container.querySelectorAll('nav.fixed');
    expect(bars.length).toBeGreaterThan(0);
    bars.forEach((bar) => {
      Array.from(bar.querySelectorAll('a')).forEach((a) => {
        // The primary bar is 64px; the secondary strip is 44px, which is the
        // accessible minimum. Either way, nothing is a small tap target.
        expect(a.className).toMatch(/min-h-\[(64|44)px\]/);
      });
    });
  });

  test('a responder gets the shared internal layout from the same shell', () => {
    setRole('SAFETY_RESPONDER');
    // The shell branches on role, so the responder experience must be unchanged.
    // ThemeProvider is needed only because the shared <Layout> renders <Header>.
    render(
      <AuthContext.Provider value={contextValue()}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/safety/dashboard']}>
            <WomenSafetyPageShell title="Safety" crumb="x">inner</WomenSafetyPageShell>
          </MemoryRouter>
        </ThemeProvider>
      </AuthContext.Provider>
    );
    expect(screen.getByText('inner')).toBeInTheDocument();
    // The internal sidebar is present for them, which is the point.
    expect(screen.getByText(/Demo Workflow Guide/i)).toBeInTheDocument();
  });
});

describe('3. a WOMEN_USER cannot enter an internal module route', () => {
  const internalPaths = [
    '/cases',
    '/cases/abc',
    '/documents',
    '/documents/upload',
    '/workflow',
    '/evidence',
    '/audit',
    '/security',
    '/sharing',
    '/search',
    '/ai-analysis',
    '/safety',
    '/safety/emergency',
    '/safety/emergency/evt-1',
    '/safety/hub',
    '/safety/contacts',
    '/safety/journeys',
    '/safety/escalations',
    '/admin/users',
    '/demo-guide',
    '/women/dashboard',
  ];

  test.each(internalPaths)('%s redirects her to her own home and never renders the page', (path) => {
    renderAt(
      path,
      <Routes>
        <Route
          path={path}
          element={
            <InternalRoute permissions={['cases.view']}>
              <p>INTERNAL PAGE LEAKED</p>
            </InternalRoute>
          }
        />
        <Route path="/women-safety/home" element={<p>HER HOME</p>} />
        <Route path="/forbidden" element={<p>INTERNAL FORBIDDEN PAGE</p>} />
      </Routes>
    );
    expect(screen.getByText('HER HOME')).toBeInTheDocument();
    expect(screen.queryByText('INTERNAL PAGE LEAKED')).toBeNull();
    // Not /forbidden either: that page speaks in internal RBAC language and
    // links to a dashboard she does not have.
    expect(screen.queryByText('INTERNAL FORBIDDEN PAGE')).toBeNull();
  });

  test('an anonymous visitor is sent to login, not to the safety home', () => {
    authenticated = false;
    renderAt(
      '/cases',
      <Routes>
        <Route path="/cases" element={<InternalRoute permissions={['cases.view']}><p>INTERNAL</p></InternalRoute>} />
        <Route path="/login" element={<p>LOGIN</p>} />
        <Route path="/women-safety/home" element={<p>HER HOME</p>} />
      </Routes>
    );
    expect(screen.getByText('LOGIN')).toBeInTheDocument();
    expect(screen.queryByText('HER HOME')).toBeNull();
  });

  test('a responder is unaffected: the page renders', () => {
    setRole('SAFETY_RESPONDER');
    renderAt(
      '/cases',
      <Routes>
        <Route path="/cases" element={<InternalRoute permissions={['cases.view']}><p>RESPONDER CASES</p></InternalRoute>} />
        <Route path="/women-safety/home" element={<p>HER HOME</p>} />
      </Routes>
    );
    expect(screen.getByText('RESPONDER CASES')).toBeInTheDocument();
  });

  test('an allowed employee role without the permission still gets /forbidden', () => {
    // The WOMEN_USER rule must not soften the normal permission check.
    setRole('LEGAL_OFFICER');
    renderAt(
      '/cases',
      <Routes>
        <Route path="/cases" element={<InternalRoute permissions={['cases.view']}><p>CASES</p></InternalRoute>} />
        <Route path="/forbidden" element={<p>FORBIDDEN</p>} />
        <Route path="/women-safety/home" element={<p>HER HOME</p>} />
      </Routes>
    );
    expect(screen.getByText('FORBIDDEN')).toBeInTheDocument();
  });
});

describe('4. the sign-out control works and stays personal', () => {
  test('signing out ends the session and returns to the WOMEN SAFETY login', async () => {
    renderAt(
      '/women-safety/home',
      <Routes>
        <Route path="/women-safety/home" element={<PersonalSafetyLayout><p>content</p></PersonalSafetyLayout>} />
        {/* Both destinations are declared: the assertion below proves which one
            she actually reaches. Returning to the staff entry point after
            signing out of a safety app was the original defect. */}
        <Route path="/women-safety/login" element={<p>WOMEN SAFETY LOGIN</p>} />
        <Route path="/login" element={<p>INTERNAL PRODUCT CHOOSER</p>} />
        <Route path="/internal-login" element={<p>STAFF ROLE SELECT</p>} />
      </Routes>
    );
    await userEvent.click(screen.getByRole('button', { name: /sign out/i }));
    expect(logout).toHaveBeenCalled();
    expect(screen.getByText('WOMEN SAFETY LOGIN')).toBeInTheDocument();
    expect(screen.queryByText('INTERNAL PRODUCT CHOOSER')).toBeNull();
    expect(screen.queryByText('STAFF ROLE SELECT')).toBeNull();
  });
});
