/**
 * The personal safety pages that are new to this product: My Movement, Safety
 * History, My Profile, plus the map and live-tracking behaviour they depend on.
 *
 * What is being pinned down here, and why each one matters:
 *
 *   1. "My Movement" means HER OWN current journey. The requirement is explicit
 *      that it must not mean all women, all users, or historical locations, and
 *      that no active journey must be a clean empty state rather than a 404.
 *   2. Safety History shows her own records and no internal operations data.
 *   3. Profile exposes no role/permission/clearance vocabulary, and never shows
 *      a green tick for a verification that did not happen.
 *   4. The map is real: Leaflet + OpenStreetMap tiles with attribution. It must
 *      never draw a stand-in map or print a fabricated distance or route.
 *   5. Live tracking runs only while a journey is active and ALWAYS clears its
 *      watcher. A leaked watcher is a privacy failure, not a UI bug.
 */
import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

import WomenSafetyMovementPage from '../WomenSafetyMovementPage';
import WomenSafetyHistoryPage from '../WomenSafetyHistoryPage';
import WomenSafetyProfilePage from '../WomenSafetyProfilePage';
import SafetyMapPanel from '../../../components/safety/SafetyMapPanel';
import useJourneyLocationTracking from '../../../hooks/useJourneyLocationTracking';
import emergencyService from '../../../services/emergency.service';
import safetyProfileService from '../../../services/safetyProfile.service';
import mapsService from '../../../services/maps.service';
import { ThemeProvider } from '../../../context/ThemeContext';
import { AuthContext } from '../../../context/AuthContext';

jest.mock('../../../services/emergency.service');
jest.mock('../../../services/safetyProfile.service');
jest.mock('../../../services/auth.service');

const ok = (data) => ({ data: { data } });

// These pages render inside the real shell, which reads the signed-in identity
// to decide between the personal layout and the internal one. A real context
// with a WOMEN_USER is supplied so the genuine code path runs.
const authValue = {
  user: { _id: 'w1', name: 'Asha Rao', role: 'WOMEN_USER' },
  token: 'test-token',
  loading: false,
  isAuthenticated: true,
  role: 'WOMEN_USER',
  permissions: [],
  hasPermission: () => false,
  hasAnyPermission: () => false,
  login: jest.fn(),
  loginWomenSafety: jest.fn(),
  register: jest.fn(),
  registerWomenSafety: jest.fn(),
  verifyMFA: jest.fn(),
  refreshToken: jest.fn(),
  logout: jest.fn(),
};

function renderPage(element) {
  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter>
        <ThemeProvider>{element}</ThemeProvider>
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('1. My Movement is her own active journey only', () => {
  test('no active journey is a calm empty state, not an error and not a 404', async () => {
    safetyProfileService.getMyMovement.mockResolvedValue(
      ok({
        hasActiveJourney: false,
        sharing: false,
        journey: null,
        currentLocation: null,
        message: 'You have no journey running.',
      })
    );
    renderPage(<WomenSafetyMovementPage />);

    await waitFor(() =>
      expect(screen.getByText(/not sharing your location/i)).toBeInTheDocument()
    );
    // The action she needs is offered.
    expect(screen.getByRole('button', { name: /start journey/i })).toBeInTheDocument();
    // And it is explicitly NOT an error banner.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/try again/i)).toBeNull();
  });

  test('the request never carries an identity parameter', async () => {
    // Ownership comes from the verified token. If the client ever started
    // sending ?userId=, that would be the IDOR this screen must not enable.
    safetyProfileService.getMyMovement.mockResolvedValue(
      ok({ hasActiveJourney: false, sharing: false, journey: null, currentLocation: null })
    );
    renderPage(<WomenSafetyMovementPage />);
    await waitFor(() => expect(safetyProfileService.getMyMovement).toHaveBeenCalled());
    expect(safetyProfileService.getMyMovement.mock.calls[0]).toHaveLength(0);
  });

  test('an active journey shows her own last known position with its real age', async () => {
    const recorded = new Date(Date.now() - 4 * 60000);
    safetyProfileService.getMyMovement.mockResolvedValue(
      ok({
        hasActiveJourney: true,
        sharing: true,
        journey: {
          journeyId: 'j-1',
          destination: 'Andheri station',
          startedAt: new Date(Date.now() - 10 * 60000).toISOString(),
          expectedArrivalAt: new Date(Date.now() + 20 * 60000).toISOString(),
        },
        currentLocation: {
          lat: 19.1197,
          lng: 72.8464,
          accuracy: 12,
          recordedAt: recorded.toISOString(),
          ageMinutes: 4,
          isFresh: true,
        },
      })
    );
    renderPage(<WomenSafetyMovementPage />);

    await waitFor(() => expect(screen.getByText(/journey in progress/i)).toBeInTheDocument());
    expect(screen.getByText(/andheri station/i)).toBeInTheDocument();
    expect(screen.getByText(/19\.11970, 72\.84640/)).toBeInTheDocument();
    // Stated with its age rather than presented as a live feed.
    expect(screen.getByText(/accurate to about 12 m/i)).toBeInTheDocument();
    // It never claims to be tracking other people.
    expect(screen.queryByText(/all women|all users|other women/i)).toBeNull();
  });

  test('a stale position is labelled as last recorded, not live', async () => {
    safetyProfileService.getMyMovement.mockResolvedValue(
      ok({
        hasActiveJourney: true,
        sharing: true,
        journey: { journeyId: 'j-1', destination: 'Home' },
        currentLocation: {
          lat: 19.1,
          lng: 72.8,
          accuracy: 30,
          recordedAt: new Date(Date.now() - 45 * 60000).toISOString(),
          ageMinutes: 45,
          isFresh: false,
        },
      })
    );
    renderPage(<WomenSafetyMovementPage />);
    await waitFor(() =>
      expect(screen.getByText(/not a live reading/i)).toBeInTheDocument()
    );
  });

  test('a failed request shows human copy with a retry', async () => {
    safetyProfileService.getMyMovement.mockRejectedValue(
      Object.assign(new Error('boom'), { response: { status: 500 } })
    );
    renderPage(<WomenSafetyMovementPage />);

    await waitFor(() => expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument());
    const text = document.body.textContent;
    expect(text).not.toMatch(/AxiosError|MongoError|status 500|undefined|NaN|\bat Object\b/);
  });
});

describe('2. Safety History shows her own records as a timeline', () => {
  test('journeys and alerts are merged newest first, grouped by day', async () => {
    emergencyService.listJourneys.mockResolvedValue(
      ok({
        journeys: [
          { journeyId: 'j-1', destination: 'Home', status: 'COMPLETED', startedAt: new Date().toISOString() },
        ],
      })
    );
    emergencyService.listMyEvents.mockResolvedValue(
      ok({
        events: [
          {
            eventId: 'e-1',
            eventType: 'SOS',
            status: 'ACKNOWLEDGED',
            createdAt: new Date(Date.now() - 86400000).toISOString(),
          },
        ],
      })
    );
    renderPage(<WomenSafetyHistoryPage />);

    await waitFor(() => expect(screen.getByText(/journey completed safely/i)).toBeInTheDocument());
    expect(screen.getByText(/today/i)).toBeInTheDocument();
    expect(screen.getByText(/yesterday/i)).toBeInTheDocument();
    expect(screen.getByText(/sos emergency alert/i)).toBeInTheDocument();
  });

  test('it reads her OWN events endpoint, never the responder feed', async () => {
    emergencyService.listJourneys.mockResolvedValue(ok({ journeys: [] }));
    emergencyService.listMyEvents.mockResolvedValue(ok({ events: [] }));
    renderPage(<WomenSafetyHistoryPage />);
    await waitFor(() => expect(emergencyService.listMyEvents).toHaveBeenCalled());

    // GET /emergency (responder feed, every woman's alerts) must never be
    // called from a survivor's history screen.
    expect(emergencyService.listEvents).not.toHaveBeenCalled();
  });

  test('an empty history explains itself instead of looking broken', async () => {
    emergencyService.listJourneys.mockResolvedValue(ok({ journeys: [] }));
    emergencyService.listMyEvents.mockResolvedValue(ok({ events: [] }));
    renderPage(<WomenSafetyHistoryPage />);

    await waitFor(() => expect(screen.getByText(/nothing here yet/i)).toBeInTheDocument());
    expect(screen.getByRole('link', { name: /start a journey/i })).toBeInTheDocument();
  });

  test('one failed source does not blank the whole timeline', async () => {
    emergencyService.listJourneys.mockResolvedValue(
      ok({ journeys: [{ journeyId: 'j-1', destination: 'Work', status: 'COMPLETED', startedAt: new Date().toISOString() }] })
    );
    emergencyService.listMyEvents.mockRejectedValue(new Error('network'));
    renderPage(<WomenSafetyHistoryPage />);

    // The journey history still renders; the failure is disclosed, not hidden.
    await waitFor(() => expect(screen.getByText(/journey completed safely/i)).toBeInTheDocument());
    expect(screen.getByText(/could not load your safety alerts/i)).toBeInTheDocument();
    // And it is explicitly NOT the total-failure state.
    expect(screen.queryByRole('button', { name: /try again/i })).toBeNull();
  });

  test('it exposes no internal operations data', async () => {
    emergencyService.listJourneys.mockResolvedValue(
      ok({
        journeys: [
          { journeyId: 'j-1', destination: 'Court', status: 'COMPLETED', startedAt: new Date().toISOString() },
        ],
      })
    );
    emergencyService.listMyEvents.mockResolvedValue(ok({ events: [] }));
    renderPage(<WomenSafetyHistoryPage />);

    await waitFor(() => expect(screen.getByText(/journey completed safely/i)).toBeInTheDocument());
    const text = document.body.textContent;
    ['Assigned to', 'Escalated to', 'Case', 'Evidence', 'Audit', 'Responder note']
      .forEach((term) => expect(text).not.toMatch(new RegExp(term, 'i')));
  });
});

describe('3. My Profile speaks only personal-safety language', () => {
  beforeEach(() => {
    safetyProfileService.getMyProfile.mockResolvedValue(
      ok({ fullName: 'Asha Rao', mobile: '+91 98765 43210', email: 'asha@example.com', homeAddress: { line1: '12 Marine Drive' } })
    );
    emergencyService.listContacts.mockResolvedValue(
      ok({ contacts: [{ contactId: 'c-1', name: 'Mother', phone: '+91 90000 00000', isPrimary: true }] })
    );
    safetyProfileService.getPhoneVerificationSupport.mockResolvedValue(ok({ supported: false, configured: false }));
  });

  test('shows her details and never internal role vocabulary', async () => {
    renderPage(<WomenSafetyProfilePage />);
    await waitFor(() => expect(screen.getByText('Asha Rao')).toBeInTheDocument());

    const text = document.body.textContent;
    ['Clearance', 'RBAC', 'Permission', 'Role', 'Case access', 'Officer', 'Admin']
      .forEach((term) => expect(text).not.toMatch(new RegExp(`\\b${term}\\b`, 'i')));
  });

  test('phone verification is stated as unavailable, never ticked', async () => {
    renderPage(<WomenSafetyProfilePage />);
    await waitFor(() =>
      expect(screen.getByText(/phone verification is currently unavailable/i)).toBeInTheDocument()
    );
    expect(screen.queryByText(/your mobile number is verified/i)).toBeNull();
  });

  test('a failed verification lookup is not reported as a missing provider', async () => {
    // A 500 here is a broken request, NOT evidence that no SMS vendor is
    // configured. Telling her "verification is currently unavailable" here
    // would misreport a transient fault as a product capability.
    safetyProfileService.getPhoneVerificationSupport.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 500'), { isAxiosError: true })
    );

    renderPage(<WomenSafetyProfilePage />);
    await screen.findByLabelText('Address', { selector: 'input' });

    expect(
      screen.getByText(/could not check your verification status/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/phone verification is currently unavailable/i)).toBeNull();
    expect(screen.queryByText(/is verified/i)).toBeNull();
  });

  test('a real verification is reported when the backend says so', async () => {
    safetyProfileService.getMyProfile.mockResolvedValue(
      ok({ fullName: 'Asha', mobile: '+91 98765 43210', email: 'a@b.com', phoneVerification: { verified: true } })
    );
    renderPage(<WomenSafetyProfilePage />);
    await waitFor(() =>
      expect(screen.getByText(/your mobile number is verified/i)).toBeInTheDocument()
    );
  });

  test('the home address enforces the shared 300 character limit', async () => {
    safetyProfileService.updateMyProfile.mockResolvedValue(
      ok({ fullName: 'Asha', mobile: '+91 98765 43210', email: 'a@b.com', homeAddress: { line1: 'short' } })
    );
    renderPage(<WomenSafetyProfilePage />);
    const input = await screen.findByLabelText('Address', { selector: 'input' });
    expect(input).toHaveAttribute('maxLength', '300');
  });

  test('an over-length address is refused client-side with a human message', async () => {
    renderPage(<WomenSafetyProfilePage />);
    const input = await screen.findByLabelText('Address', { selector: 'input' });

    // Bypass maxLength to prove the guard is not only an HTML attribute.
    const long = 'x'.repeat(400);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, long);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await userEvent.click(screen.getByRole('button', { name: /save address/i }));

    await waitFor(() =>
      expect(screen.getByText(/please keep this under 300 characters/i)).toBeInTheDocument()
    );
    expect(safetyProfileService.updateMyProfile).not.toHaveBeenCalled();
  });

  test('a server failure is shown as copy, never as an AxiosError', async () => {
    safetyProfileService.updateMyProfile.mockRejectedValue(
      Object.assign(new Error('x'), { response: { status: 400, data: { message: 'Address is too long.' } } })
    );
    renderPage(<WomenSafetyProfilePage />);
    const input = await screen.findByLabelText('Address', { selector: 'input' });
    await userEvent.type(input, '12 Marine Drive');
    await userEvent.click(screen.getByRole('button', { name: /save address/i }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/address is too long/i));
    expect(document.body.textContent).not.toMatch(/AxiosError|status 400|\bat Object\b/);
  });
});

describe('4. the map is real or it is absent — never a stand-in', () => {
  test('renders a real OpenStreetMap map with the required attribution', async () => {
    renderPage(<SafetyMapPanel title="Journey map" origin={{ lat: 19.1197, lng: 72.8464 }} />);
    // Leaflet + OpenStreetMap need no key, so the map is genuinely available.
    expect(mapsService.isConfigured()).toBe(true);
    // Attribution is present even before tiles finish loading.
    expect(screen.getByRole('link', { name: /openstreetmap/i })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/loading the map/i)).toBeNull());
  });

  test('it never fabricates a distance, duration or route', () => {
    const { container } = renderPage(<SafetyMapPanel title="Journey map" origin={{ lat: 19, lng: 72 }} />);
    const text = container.textContent;
    expect(text).not.toMatch(/\d+\s?(km|kilometres|miles)/i);
    expect(text).not.toMatch(/\d+\s?(min|minutes)\s+(away|travel|drive)/i);
  });

  test('the provider module reports no route or search rather than inventing data', async () => {
    expect(mapsService.isConfigured()).toBe(true);

    const places = await mapsService.searchPlaces('andheri');
    const directions = await mapsService.getDirections({ origin: {}, destination: {} });

    // Each returns an explicit "no", never a plausible-looking result.
    expect(places.ok).toBe(false);
    expect(directions.ok).toBe(false);
    expect(JSON.stringify(directions)).not.toMatch(/"(distance|duration|value|path)"/);
  });

  test('if Leaflet cannot load it says so instead of showing an empty map', async () => {
    const loadSpy = jest.spyOn(mapsService, 'load').mockRejectedValueOnce(new Error('boom'));
    renderPage(<SafetyMapPanel title="Journey map" origin={{ lat: 19.1197, lng: 72.8464 }} />);

    await waitFor(() =>
      expect(screen.getByText(/the map could not be loaded/i)).toBeInTheDocument()
    );
    // The badge repeats the words, so assert the badge exists.
    expect(screen.getByText(/could not load/i)).toBeInTheDocument();
    loadSpy.mockRestore();
  });
});

describe('5. live tracking watches only an active journey and always stops', () => {
  let watchCallbacks;
  let clearWatch;
  let watchPosition;

  /**
   * Minimal hook harness. @testing-library/react-hooks is not a dependency of
   * this project and adding one purely for a test is not worth it: a component
   * that records the hook's return value exercises the identical code path,
   * including effect cleanup on unmount.
   */
  let latest;
  function Harness({ journeyId, enabled, onError }) {
    latest = useJourneyLocationTracking({ journeyId, enabled, onError });
    return null;
  }

  function mount({ journeyId, enabled = true, onError } = {}) {
    const view = render(<Harness journeyId={journeyId} enabled={enabled} onError={onError} />);
    return {
      view,
      get state() {
        return latest.state;
      },
      rerender: (props) => view.rerender(<Harness {...props} />),
      unmount: view.unmount,
    };
  }

  beforeEach(() => {
    watchCallbacks = [];
    clearWatch = jest.fn();
    watchPosition = jest.fn((onSuccess) => {
      watchCallbacks.push(onSuccess);
      return 77;
    });
    // jsdom does not implement navigator.geolocation at all, so it has to be
    // DEFINED rather than spied on. defineProperty is configurable, so the
    // afterEach can remove it again and leave no leak into other suites.
    Object.defineProperty(window.navigator, 'geolocation', {
      configurable: true,
      writable: true,
      value: { watchPosition, clearWatch },
    });
    emergencyService.checkInJourney.mockResolvedValue({ data: { data: {} } });
  });

  afterEach(() => {
    delete window.navigator.geolocation;
  });

  test('it does not start a watcher when there is no journey', () => {
    mount({ journeyId: null, enabled: false });
    expect(watchPosition).not.toHaveBeenCalled();
  });

  test('it does not start a watcher while disabled even with a journey id', () => {
    mount({ journeyId: 'j-1', enabled: false });
    expect(watchPosition).not.toHaveBeenCalled();
  });

  test('it watches while the journey is active and sends a real check-in', async () => {
    const hook = mount({ journeyId: 'j-1', enabled: true });
    expect(watchPosition).toHaveBeenCalledTimes(1);
    expect(hook.state).toBe('requesting');

    await act(async () => {
      watchCallbacks[0]({
        coords: { latitude: 19.1197, longitude: 72.8464, accuracy: 8 },
        timestamp: Date.now(),
      });
    });

    await waitFor(() => expect(emergencyService.checkInJourney).toHaveBeenCalledTimes(1));
    const [journeyId, payload] = emergencyService.checkInJourney.mock.calls[0];
    expect(journeyId).toBe('j-1');
    expect(payload.lat).toBe(19.1197);
    expect(payload.lng).toBe(72.8464);
    // `automatic` is the field the backend reads; a `method` string would be
    // silently dropped and the update stored as if she had typed it.
    expect(payload.automatic).toBe(true);
    expect(Number.isFinite(Date.parse(payload.capturedAt))).toBe(true);
  });

  test('THE PRIVACY RULE: the watcher is cleared on unmount', () => {
    const hook = mount({ journeyId: 'j-1', enabled: true });
    expect(clearWatch).not.toHaveBeenCalled();
    hook.unmount();
    // If this fails, the browser keeps reporting her position forever after she
    // leaves the page. That is the single worst failure in this feature.
    expect(clearWatch).toHaveBeenCalledWith(77);
  });

  test('the watcher is cleared when the journey is completed', () => {
    const hook = mount({ journeyId: 'j-1', enabled: true });
    expect(clearWatch).not.toHaveBeenCalled();
    hook.rerender({ journeyId: 'j-1', enabled: false });
    expect(clearWatch).toHaveBeenCalledWith(77);
  });

  test('it is cleared when the journey itself changes, with no duplicate watchers', () => {
    const hook = mount({ journeyId: 'j-1', enabled: true });
    hook.rerender({ journeyId: 'j-2', enabled: true });
    // The old watcher is released before the new one is created.
    expect(clearWatch).toHaveBeenCalledWith(77);
    expect(watchPosition).toHaveBeenCalledTimes(2);
  });

  test('it refuses an implausible coordinate instead of sending it', async () => {
    mount({ journeyId: 'j-1', enabled: true });
    await act(async () => {
      watchCallbacks[0]({
        coords: { latitude: 0, longitude: 0, accuracy: 5 },
        timestamp: Date.now(),
      });
    });
    // Null Island is the classic broken-GPS value and must never be stored.
    expect(emergencyService.checkInJourney).not.toHaveBeenCalled();
  });

  test('a stationary device does not create an unbounded record count', async () => {
    mount({ journeyId: 'j-1', enabled: true });

    // Ten fixes a few metres apart inside the throttle window: one send, at most.
    const emit = watchCallbacks[0];
    const now = Date.now();
    for (let i = 0; i < 10; i += 1) {
      const offset = i * 0.00001;
      // eslint-disable-next-line no-await-in-loop
      await act(async () => {
        emit({
          coords: { latitude: 19.1197 + offset, longitude: 72.8464 + offset, accuracy: 8 },
          timestamp: now,
        });
      });
    }

    expect(emergencyService.checkInJourney.mock.calls.length).toBeLessThanOrEqual(1);
  });

  test('a failed update does not silently end tracking', async () => {
    emergencyService.checkInJourney.mockRejectedValue(new Error('offline'));
    const onError = jest.fn();
    const hook = mount({ journeyId: 'j-1', enabled: true, onError });

    await act(async () => {
      watchCallbacks[0]({
        coords: { latitude: 19.1197, longitude: 72.8464, accuracy: 8 },
        timestamp: Date.now(),
      });
    });

    await waitFor(() => expect(onError).toHaveBeenCalled());
    expect(hook.state).toBe('error');
    // Crucially the watcher is still registered: the next fix can succeed.
    expect(clearWatch).not.toHaveBeenCalled();
  });
  test('it does not claim live sharing before the first update has been sent', async () => {
    const onError = jest.fn();
    const hook = mount({ journeyId: 'j1', enabled: true }, { onError });

    // The watcher is installed and permission may be pending. Calling it "Live"
    // here would be a reassuring lie: nothing has been shared yet.
    expect(hook.state).toBe('requesting');

    await act(async () => {
      watchCallbacks[0]({
        coords: { latitude: 19.1197, longitude: 72.8464, accuracy: 10 },
        timestamp: Date.now(),
      });
    });

    await waitFor(() => expect(hook.state).toBe('active'));
    expect(emergencyService.checkInJourney).toHaveBeenCalledTimes(1);
  });

  test('an inline onError does not tear the watcher down and rebuild it', async () => {
    // Call sites pass an inline arrow, so if onError were a dependency of the
    // effect, every parent render would clearWatch + watchPosition again.
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    let renders = 0;

    const App = () => {
      renders += 1;
      const [, force] = useState(0);
      // Deliberately a NEW arrow on every render, as the real pages do.
      useJourneyLocationTracking({
        journeyId: 'j1',
        enabled: true,
        onError: () => force((n) => n + 1),
      });
      return null;
    };

    await act(async () => {
      root.render(<App />);
    });
    expect(watchPosition).toHaveBeenCalledTimes(1);

    await act(async () => {
      watchCallbacks[0]({
        coords: { latitude: 19.1197, longitude: 72.8464, accuracy: 10 },
        timestamp: Date.now(),
      });
    });

    // The successful send re-renders the app. The watcher must NOT have been
    // re-registered, or a journey would leak a duplicate watch per update.
    expect(watchPosition).toHaveBeenCalledTimes(1);
    expect(clearWatch).not.toHaveBeenCalled();
    expect(renders).toBeGreaterThan(1);

    await act(async () => {
      root.unmount();
    });
    document.body.removeChild(host);
  });

  test('it records the DEVICE capture time and marks the check-in automatic', async () => {
    mount({ journeyId: 'j1', enabled: true });
    const deviceTime = 1700000000000;

    await act(async () => {
      watchCallbacks[0]({
        coords: { latitude: 19.1197, longitude: 72.8464, accuracy: 10 },
        timestamp: deviceTime,
      });
    });

    await waitFor(() => expect(emergencyService.checkInJourney).toHaveBeenCalled());
    const payload = emergencyService.checkInJourney.mock.calls[0][1];
    // The backend keeps capturedAt separate from its accept time precisely so a
    // stale or replayed fix is visible. Server-side "now" would hide that.
    expect(payload.capturedAt).toBe(new Date(deviceTime).toISOString());
    // `automatic` is the flag the API actually reads; without it every watch
    // update is stored as method MANUAL, i.e. as if she had typed it.
    expect(payload.automatic).toBe(true);
  });

  test('a movement send is still rate limited to one per interval', async () => {
    jest.useFakeTimers();
    try {
      mount({ journeyId: 'j1', enabled: true });
      const base = Date.now();

      // 500 m apart is far beyond MIN_MOVE_METERS, so only the time gate can
      // stop these. Without the interval floor this writes a record every fix.
      await act(async () => {
        watchCallbacks[0]({
          coords: { latitude: 19.1197, longitude: 72.8464, accuracy: 10 },
          timestamp: base,
        });
      });
      await waitFor(() => expect(emergencyService.checkInJourney).toHaveBeenCalledTimes(1));

      const emit = watchCallbacks[0];
      for (let i = 1; i <= 4; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await act(async () => {
          emit({
            coords: { latitude: 19.1297 + i * 0.01, longitude: 72.8564, accuracy: 10 },
            timestamp: base + i * 1000,
          });
        });
      }

      expect(emergencyService.checkInJourney).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
