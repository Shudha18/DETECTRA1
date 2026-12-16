/**
 * Safe Journey address resolution.
 *
 * THE BEHAVIOUR THIS PINS DOWN: the starting point is always the real device
 * fix, and the address shown for it is the one the SERVER resolved from those
 * exact coordinates. The screen must never invent an address, never present a
 * failed lookup as if it succeeded, and never let a failed address lookup stop
 * a journey that has a real coordinate behind it.
 *
 * The browser GPS itself (useDeviceLocation) is exercised by
 * journey-start-location.test.jsx. Here the Geocoding call is the variable, so
 * the emergency service is mocked and only the address layer is under test.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import JourneyStartWizard from '../JourneyStartWizard';
import emergencyService from '../../../services/emergency.service';

jest.mock('../../../services/emergency.service', () => ({
  __esModule: true,
  default: { reverseGeocode: jest.fn() },
}));

const onStart = jest.fn();

const FIX = { coords: { latitude: 19.076, longitude: 72.8777, accuracy: 25 }, timestamp: Date.now() };

function setGeolocation(impl) {
  Object.defineProperty(window.navigator, 'geolocation', {
    value: impl,
    configurable: true,
    writable: true,
  });
}

// The service returns an axios response whose `data` is the API envelope
// `{ success, data }`; the hook unwraps both layers. Mirror that shape.
const apiResponse = (payload) => ({ data: { success: true, data: payload } });

const RESOLVED = {
  ok: true,
  configured: true,
  resolved: true,
  lat: 19.076,
  lng: 72.8777,
  formattedAddress: 'Andheri East, Mumbai, Maharashtra, India',
  components: {
    streetNumber: '12',
    route: 'MG Road',
    locality: 'Mumbai',
    state: 'Maharashtra',
    postalCode: '400001',
    country: 'India',
  },
};

const renderWizard = () =>
  render(<JourneyStartWizard onStart={onStart} busy={false} />);

const takeFix = async () => {
  fireEvent.click(screen.getByRole('button', { name: /use my current location/i }));
  await waitFor(() => expect(screen.getByText(/^Coordinates:/)).toBeInTheDocument());
};

describe('JourneyStartWizard address resolution', () => {
  beforeEach(() => {
    onStart.mockClear();
    emergencyService.reverseGeocode.mockReset();
    setGeolocation({ getCurrentPosition: (ok) => ok(FIX) });
  });

  afterEach(() => {
    setGeolocation(undefined);
    delete window.isSecureContext;
  });

  test('the address the server resolves for the fix is shown, with its real components', async () => {
    emergencyService.reverseGeocode.mockResolvedValue(apiResponse(RESOLVED));

    renderWizard();
    await takeFix();

    // The exact coordinates the device produced are what we asked Google about.
    expect(emergencyService.reverseGeocode).toHaveBeenCalledWith(19.076, 72.8777);

    expect(await screen.findByText('Mumbai, Maharashtra 400001')).toBeInTheDocument();
    expect(screen.getByText('Location details')).toBeInTheDocument();
    // Component rows come from the payload, not from a guess.
    expect(screen.getByText('Mumbai')).toBeInTheDocument();
    expect(screen.getByText('400001')).toBeInTheDocument();
  });

  test('an unconfigured lookup is reported honestly and keeps the real coordinates', async () => {
    emergencyService.reverseGeocode.mockResolvedValue(
      apiResponse({
        ok: false,
        configured: false,
        reason: 'Address lookup is not configured. You can retry or enter your location manually.',
      })
    );

    renderWizard();
    await takeFix();

    expect(
      await screen.findByText(/address lookup is not configured/i)
    ).toBeInTheDocument();
    // She is told, explicitly, that the coordinates are still recorded.
    expect(screen.getByText(/19\.07600, 72\.87770/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry address lookup/i })).toBeInTheDocument();
    // No fabricated address anywhere on the screen.
    expect(screen.queryByText('Location details')).not.toBeInTheDocument();
  });

  test('a failed lookup preserves the coordinates and offers a retry', async () => {
    emergencyService.reverseGeocode.mockRejectedValue(new Error('network down'));

    renderWizard();
    await takeFix();

    expect(
      await screen.findByText(/your location was found, but the address lookup failed/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/19\.07600, 72\.87770/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry address lookup/i })).toBeInTheDocument();
  });

  test('a refused location still never advances and never builds an address', async () => {
    setGeolocation({ getCurrentPosition: (_ok, fail) => fail({ code: 1, message: 'denied' }) });

    renderWizard();
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));

    await waitFor(() => expect(screen.getByText(/allow location/i)).toBeInTheDocument());
    expect(screen.getByText(/Where are you right now\?/i)).toBeInTheDocument();
    expect(emergencyService.reverseGeocode).not.toHaveBeenCalled();
    expect(onStart).not.toHaveBeenCalled();
  });

  test('the resolved address is labelled device-resolved and carried into the submitted journey', async () => {
    emergencyService.reverseGeocode.mockResolvedValue(apiResponse(RESOLVED));

    renderWizard();
    await takeFix();

    // Advance to the review step (index 4), typing a manual destination so the
    // destination step is valid.
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));
    await waitFor(() => expect(screen.getByText(/step 2 of 6: current/i)).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/where are you going\?/i), { target: { value: 'Home' } });
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));
    await waitFor(() => expect(screen.getByText(/step 3 of 6: current/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));
    await waitFor(() => expect(screen.getByText(/step 4 of 6: current/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));
    await waitFor(() => expect(screen.getByText(/step 5 of 6: current/i)).toBeInTheDocument());

    // The review marks the start as device-resolved, not as something she typed.
    expect(screen.getByText(/resolved from your device location/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /looks right, continue/i }));
    await waitFor(() => expect(screen.getByText(/step 6 of 6: current/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /start safe journey/i }));
    await waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));

    const payload = onStart.mock.calls[0][0];
    expect(payload.source.lat).toBe(19.076);
    expect(payload.source.lng).toBe(72.8777);
    expect(payload.source.address).toBe('Mumbai, Maharashtra 400001');
  });
});
