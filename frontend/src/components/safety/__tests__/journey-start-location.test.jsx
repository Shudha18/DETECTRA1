/**
 * Step 1 of the Safe Journey wizard must not let her walk past a missing fix.
 *
 * The wizard used to call `start.request()` and then advance to the destination
 * step whatever the result was. If the fix failed she was moved on with no
 * starting point, and the journey was eventually submitted with `source: null`:
 * a journey presented as monitored, with no idea where it began.
 *
 * So: no confirmed fix means no advance, and the reason is visible on screen.
 */
import React, { StrictMode } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import JourneyStartWizard from '../JourneyStartWizard';

const onStart = jest.fn();

function setGeolocation(impl) {
  Object.defineProperty(window.navigator, 'geolocation', {
    value: impl,
    configurable: true,
    writable: true,
  });
}

const FIX = { coords: { latitude: 19.076, longitude: 72.8777, accuracy: 25 }, timestamp: Date.now() };

const renderWizard = () =>
  render(<StrictMode><JourneyStartWizard onStart={onStart} busy={false} /></StrictMode>);

describe('JourneyStartWizard step 1', () => {
  beforeEach(() => onStart.mockClear());

  afterEach(() => {
    setGeolocation(undefined);
    delete window.isSecureContext;
  });

  test('a refused fix keeps her on step 1 and explains why', async () => {
    setGeolocation({ getCurrentPosition: (_ok, fail) => fail({ code: 1, message: 'denied' }) });

    renderWizard();

    fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));

    // Still asking where she is.
    expect(screen.getByText(/Where are you right now\?/i)).toBeInTheDocument();
    // And the actual reason is on screen, not swallowed.
    await waitFor(() => expect(screen.getByText(/allow location/i)).toBeInTheDocument());
    expect(onStart).not.toHaveBeenCalled();
  });

  test('no location means no journey is ever submitted', async () => {
    setGeolocation({ getCurrentPosition: (_ok, fail) => fail({ code: 3, message: 'timeout' }) });

    renderWizard();
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));

    await waitFor(() => expect(screen.getByText(/could not get your current location/i)).toBeInTheDocument());
    expect(screen.getByText(/Where are you right now\?/i)).toBeInTheDocument();
    expect(onStart).not.toHaveBeenCalled();
  });

  test('a real fix is accepted and she moves on to the destination step', async () => {
    setGeolocation({ getCurrentPosition: (ok) => ok(FIX) });

    renderWizard();

    fireEvent.click(screen.getByRole('button', { name: /Use my current location/i }));
    await waitFor(() => expect(screen.getByText('Live Location')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));

    // Step 2 is the destination, which is only reachable with a confirmed fix.
    expect(screen.queryByText(/Where are you right now\?/i)).not.toBeInTheDocument();
  });

  test('a coarse network fix is flagged instead of passing as trustworthy', async () => {
    // A laptop with no GPS gets an ISP city-centroid estimate, sometimes
    // kilometres out. It is a real reading, so it is kept, but a monitored
    // journey must not quietly start from it.
    setGeolocation({
      getCurrentPosition: (ok) =>
        ok({ coords: { latitude: 19.076, longitude: 72.8777, accuracy: 4200 }, timestamp: Date.now() }),
    });

    renderWizard();
    fireEvent.click(screen.getByRole('button', { name: /Use my current location/i }));

    await waitFor(() => expect(screen.getByText(/estimated it from the network/i)).toBeInTheDocument());
    expect(screen.getByText(/4\.2 km/i)).toBeInTheDocument();
  });

  test('a genuinely accurate fix is not given the coarse warning', async () => {
    setGeolocation({ getCurrentPosition: (ok) => ok(FIX) });

    renderWizard();
    fireEvent.click(screen.getByRole('button', { name: /Use my current location/i }));

    await waitFor(() => expect(screen.getByText('Live Location')).toBeInTheDocument());
    expect(screen.queryByText(/estimated it from the network/i)).not.toBeInTheDocument();
  });

  test('an insecure origin is called out rather than blamed on the browser', async () => {
    setGeolocation(undefined);
    Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });

    renderWizard();

    await waitFor(() => expect(screen.getByText(/secure connection/i)).toBeInTheDocument());
    expect(screen.getByText(/browser security rule/i)).toBeInTheDocument();
  });
});
/**
 * The primary button on each step must say what it will actually do.
 *
 * THE DEFECT THIS PINS DOWN: the footer's conditional tested
 * `step < STEPS.length - 1` BEFORE `step === 4`. The review step is index 4 and
 * the last step is index 5, so the first test was already true at the review
 * step and the review-only label was unreachable — the review screen advanced
 * with a button reading just "Continue". The design intent in the code said the
 * review step should read "Looks right, continue" so that a journey can never be
 * started from a screen full of information; the order made that wording
 * impossible to see.
 */
describe('JourneyStartWizard primary button labels', () => {
  beforeEach(() => {
    onStart.mockClear();
    setGeolocation({
      getCurrentPosition: (ok) => ok(FIX),
      watchPosition: (ok) => {
        ok(FIX);
        return 1;
      },
      clearWatch: jest.fn(),
    });
  });

  /**
   * Walk the wizard forward until `target` (a 1-based step number) is current.
   *
   * Taking the fix does not advance the wizard — she confirms it with Continue,
   * exactly as the wizard intends — so every step is driven by pressing its
   * primary button and confirming it moved.
   */
  async function advanceTo(target) {
    renderWizard();

    const useLocation = await screen.findByText(/use my current location/i);
    fireEvent.click(useLocation);
    await waitFor(() => expect(screen.getByText('Live Location')).toBeInTheDocument());

    for (let want = 2; want <= target; want += 1) {
      const landed = new RegExp(`step ${want} of 6: current`, 'i');
      let advanced = false;

      for (let press = 0; press < 4 && !advanced; press += 1) {
        // eslint-disable-next-line no-await-in-loop
        const next = screen.getByRole('button', { name: /^(continue|looks right, continue)$/i });
        // eslint-disable-next-line no-await-in-loop
        fireEvent.click(next);
        // eslint-disable-next-line no-await-in-loop
        advanced = await waitFor(() => Boolean(screen.queryByText(landed)), { timeout: 1200 });
      }
      // eslint-disable-next-line no-await-in-loop
      await waitFor(() => expect(screen.getByText(landed)).toBeInTheDocument());
    }
  }

  test('the review step reads "Looks right, continue" and does NOT start the journey', async () => {
    // 1-based: step 5 is "Review", step 6 is the final "Start" step.
    await advanceTo(5);

    const reviewButton = screen.getByText(/looks right, continue/i, { selector: 'button' });
    expect(reviewButton).toBeInTheDocument();

    fireEvent.click(reviewButton);

    await waitFor(() =>
      expect(screen.getByText(/step 6 of 6: current/i)).toBeInTheDocument()
    );
    // Still not started: advancing is all this button is allowed to do.
    expect(onStart).not.toHaveBeenCalled();
  });

  test('only the final step offers the button that starts the journey', async () => {
    await advanceTo(6);

    expect(screen.getByText(/start safe journey/i, { selector: 'button' })).toBeInTheDocument();
    expect(screen.queryByText(/looks right, continue/i, { selector: 'button' })).toBeNull();
    expect(onStart).not.toHaveBeenCalled();
  });
});
