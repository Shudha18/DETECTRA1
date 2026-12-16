/**
 * Browser geolocation, tested honestly.
 *
 * This file exists because of a bug that only appears under React 18 StrictMode.
 * `useDeviceLocation` guarded its callbacks with a `mounted` ref that was set to
 * false by an effect CLEANUP. StrictMode mounts, unmounts and remounts in
 * development, so after the double-invoke that ref stayed false for the rest of
 * the session and every real fix was discarded:
 *
 *   "Use my current location" -> nothing happens -> "Finding your location..."
 *
 * Every test below therefore renders inside <StrictMode>, because a test that
 * renders the hook once would pass against the broken version.
 *
 * The other rule pinned here: when the browser cannot give a position, the hook
 * must say WHY, and must never invent one.
 */
import React, { StrictMode } from 'react';
import { render, screen, act, waitFor } from '@testing-library/react';
import useDeviceLocation, {
  LOCATION_DENIED,
  LOCATION_INSECURE,
  LOCATION_LIVE,
  LOCATION_UNAVAILABLE,
} from '../useDeviceLocation';

function Probe({ hook = useDeviceLocation }) {
  const loc = hook();
  return (
    <div>
      <span data-testid="state">{loc.state}</span>
      <span data-testid="pos">{loc.position ? `${loc.position.lat},${loc.position.lng}` : 'none'}</span>
      <span data-testid="err">{loc.error || 'none'}</span>
      <button type="button" onClick={() => loc.request()}>go</button>
    </div>
  );
}

const goodFix = {
  coords: { latitude: 19.076, longitude: 72.8777, accuracy: 25 },
  timestamp: Date.now(),
};

function setGeolocation(impl) {
  Object.defineProperty(window.navigator, 'geolocation', {
    value: impl,
    configurable: true,
    writable: true,
  });
}

afterEach(() => {
  setGeolocation(undefined);
  delete window.isSecureContext;
});

describe('useDeviceLocation under StrictMode', () => {
  test('a real fix is accepted, not thrown away by the mounted ref', async () => {
    setGeolocation({ getCurrentPosition: (ok) => ok(goodFix) });

    render(<StrictMode><Probe /></StrictMode>);

    await act(async () => { screen.getByText('go').click(); });

    // The regression: this stayed 'requesting' with pos 'none' forever.
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent(LOCATION_LIVE));
    expect(screen.getByTestId('pos')).toHaveTextContent('19.076,72.8777');
  });

  test('re-requesting keeps working after the StrictMode remount', async () => {
    let n = 0;
    setGeolocation({
      getCurrentPosition: (ok) => {
        n += 1;
        ok({ ...goodFix, coords: { ...goodFix.coords, latitude: 19.076 + n / 1000 } });
      },
    });

    render(<StrictMode><Probe /></StrictMode>);
    await act(async () => { screen.getByText('go').click(); });
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent(LOCATION_LIVE));

    await act(async () => { screen.getByText('go').click(); });
    await waitFor(() => expect(screen.getByTestId('pos')).not.toHaveTextContent('none'));
  });

  test('a refusal is reported, not silently swallowed', async () => {
    setGeolocation({
      getCurrentPosition: (_ok, fail) => fail({ code: 1, message: 'User denied Geolocation' }),
    });

    render(<StrictMode><Probe /></StrictMode>);
    await act(async () => { screen.getByText('go').click(); });

    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent(LOCATION_DENIED));
    expect(screen.getByTestId('err')).toHaveTextContent(/allow location/i);
    expect(screen.getByTestId('pos')).toHaveTextContent('none');
  });

  test('a position error is its own state, distinct from a refusal', async () => {
    setGeolocation({ getCurrentPosition: (_ok, fail) => fail({ code: 3, message: 'Timeout' }) });

    render(<StrictMode><Probe /></StrictMode>);
    await act(async () => { screen.getByText('go').click(); });

    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent(LOCATION_UNAVAILABLE));
  });

  test('a null-island or nonsensical fix is refused rather than trusted', async () => {
    setGeolocation({
      getCurrentPosition: (ok) => ok({ coords: { latitude: 0, longitude: 0, accuracy: 10 }, timestamp: Date.now() }),
    });

    render(<StrictMode><Probe /></StrictMode>);
    await act(async () => { screen.getByText('go').click(); });

    await waitFor(() => expect(screen.getByTestId('pos')).toHaveTextContent('none'));
    expect(screen.getByTestId('state')).not.toHaveTextContent(LOCATION_LIVE);
  });

  test('an insecure origin is named as such, not blamed on the browser', async () => {
    // A LAN address over plain http has no navigator.geolocation at all. The
    // old copy told her to change browser settings, which were never the cause.
    setGeolocation(undefined);
    Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });

    render(<StrictMode><Probe /></StrictMode>);

    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent(LOCATION_INSECURE));
    expect(screen.getByTestId('err')).toHaveTextContent(/https/i);
    expect(screen.getByTestId('err')).toHaveTextContent(/browser security rule/i);
  });
});