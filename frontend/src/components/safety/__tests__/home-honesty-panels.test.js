/**
 * The two panels that keep the home screen honest.
 *
 * Both exist because the alternative was a plausible-looking lie:
 *
 *   - MovementStatusPanel. DETECTRA has no continuous tracking. Location is
 *     shared only while a Safe Journey is in progress, and only the most recent
 *     check-in is held. Rendering a "live" dot, or a position next to a journey
 *     that ended, would tell her she is being watched when she is not — and
 *     would keep showing a coordinate she never asked to keep seeing.
 *
 *   - OfficialContactsPanel. A wrong emergency number is worse than an honest
 *     gap, so this component has no hard-coded number and no fallback. When the
 *     deployment has published nothing, it says so, and it also states which
 *     alerting channels are not wired up instead of letting silence imply that
 *     raising SOS already texted somebody.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import MovementStatusPanel from '../MovementStatusPanel';
import OfficialContactsPanel from '../OfficialContactsPanel';

describe('1. MovementStatusPanel', () => {
  const panel = (props) => render(<MovementStatusPanel {...props} />);

  test('no journey: says nothing is being shared, and shows no coordinates', () => {
    const { container } = panel({
      movement: { hasActiveJourney: false, sharing: false, journey: null, currentLocation: null, message: 'You have no journey running.' },
      loading: false,
    });
    expect(screen.getByText('Not sharing')).toBeInTheDocument();
    expect(container.textContent).toMatch(/no journey running/i);
    // Nothing that could be read as a position.
    expect(container.textContent).not.toMatch(/\d+\.\d{3,}/);
  });

  test('an active journey states that sharing is on, in plain words', () => {
    panel({
      movement: {
        hasActiveJourney: true,
        sharing: true,
        journey: { journeyId: 'j1', status: 'ON_TRACK', destination: 'University', isConcluded: false },
        currentLocation: { lat: 19.076, lng: 72.8777, recordedAt: new Date().toISOString(), ageMinutes: 2, isFresh: true, method: 'MANUAL' },
      },
      loading: false,
    });
    expect(screen.getByText('Sharing during your journey')).toBeInTheDocument();
    expect(screen.getByText(/responder can see where you are/i)).toBeInTheDocument();
    expect(screen.getByText(/19\.07600, 72\.87770/)).toBeInTheDocument();
  });

  test('never calls a check-in "live"', () => {
    // Even for a check-in seconds old. There is no continuous feed in the
    // product, so the word would be false.
    panel({
      movement: {
        hasActiveJourney: true,
        sharing: true,
        journey: { journeyId: 'j1', status: 'ON_TRACK', isConcluded: false },
        currentLocation: { lat: 1, lng: 2, recordedAt: new Date().toISOString(), ageMinutes: 0, isFresh: true },
      },
      loading: false,
    });
    expect(screen.getByText(/Last place you checked in/i)).toBeInTheDocument();
    expect(screen.getByText(/recent$/)).toBeInTheDocument();
  });

  test('a stale check-in says so rather than pretending it is current', () => {
    panel({
      movement: {
        hasActiveJourney: true,
        sharing: true,
        journey: { journeyId: 'j1', status: 'ON_TRACK', isConcluded: false },
        currentLocation: { lat: 1, lng: 2, recordedAt: new Date(Date.now() - 5400000).toISOString(), ageMinutes: 90, isFresh: false },
      },
      loading: false,
    });
    expect(screen.getByText(/not a live feed/i)).toBeInTheDocument();
  });

  test('a concluded journey shows the trip but never a position', () => {
    const { container } = panel({
      movement: {
        hasActiveJourney: false,
        sharing: false,
        journey: { journeyId: 'j1', status: 'COMPLETED', destination: 'University', isConcluded: true, startedAt: new Date().toISOString() },
        currentLocation: null,
      },
      loading: false,
    });
    expect(screen.getByText('Not sharing')).toBeInTheDocument();
    expect(screen.getByText(/has ended/i)).toBeInTheDocument();
    // The trip is still described, so she can see it finished.
    expect(screen.getByText(/Last trip to University/)).toBeInTheDocument();
    // But no coordinates and no position block at all.
    expect(screen.queryByText(/Last place you checked in/i)).toBeNull();
    expect(container.textContent).not.toMatch(/19\.07/);
  });

  test('states plainly that there is no continuous tracking', () => {
    const { container } = panel({
      movement: { hasActiveJourney: true, sharing: true, journey: { journeyId: 'j', isConcluded: false }, currentLocation: null },
      loading: false,
    });
    expect(container.textContent).toMatch(/does not track you continuously/i);
    expect(container.textContent).toMatch(/does not build a history/i);
  });

  test('a failure is shown as a failure, not as "not sharing"', () => {
    // Conflating "we could not check" with "we are not sharing you" would be
    // exactly the wrong thing to tell someone in this situation.
    panel({ movement: null, loading: false, error: 'We could not confirm whether your location is being shared.', onRetry: () => {} });
    expect(screen.getByText(/could not confirm/i)).toBeInTheDocument();
    expect(screen.queryByText('Not sharing')).toBeNull();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });
});

describe('2. OfficialContactsPanel', () => {
  const panel = (props) => render(<OfficialContactsPanel loading={false} {...props} />);

  const unconfigured = {
    configured: false,
    emergency: { available: false, value: null, label: 'Emergency number', message: 'Emergency contact number is not configured.' },
    safetyOfficer: { available: false, value: null, label: 'Women Safety Officer', message: 'Women Safety Officer contact is not configured.' },
    channels: { sms: false, voiceCall: false, pushNotification: false, policeDispatch: false },
  };

  test('an unconfigured deployment shows no number at all', () => {
    const { container } = panel({ contacts: unconfigured });
    expect(screen.getAllByText('Not available').length).toBeGreaterThanOrEqual(2);
    // No tel: link, because there is nothing real to call.
    expect(container.innerHTML).not.toContain('href="tel:');
    expect(container.innerHTML).not.toMatch(/\+\d{6,}/);
  });

  test('says the entries are unconfigured instead of showing a placeholder', () => {
    panel({ contacts: unconfigured });
    expect(screen.getByText(/has not published a DETECTRA emergency number/i)).toBeInTheDocument();
    // And reassures her that her own contacts still work.
    expect(screen.getByText(/your own emergency contacts still work/i)).toBeInTheDocument();
  });

  test('states that DETECTRA does not contact the police for her', () => {
    // The single most important honest line on this screen. An unconfigured
    // deployment must never let a woman believe SOS reached the police.
    panel({ contacts: unconfigured });
    expect(screen.getByText(/does not contact the police for you/i)).toBeInTheDocument();
    expect(screen.getByText(/call your local emergency number/i)).toBeInTheDocument();
  });

  test('states that no SMS or voice call is placed automatically', () => {
    panel({ contacts: unconfigured });
    expect(screen.getByText(/not sent an SMS/i)).toBeInTheDocument();
    expect(screen.getByText(/no phone call is placed automatically/i)).toBeInTheDocument();
  });

  test('a configured deployment renders real numbers as callable links', () => {
    const { container } = panel({
      contacts: {
        configured: true,
        emergency: { available: true, value: '112', label: 'Emergency number', message: null },
        safetyOfficer: { available: true, value: 'safety@example.org', method: 'EMAIL', label: 'Women Safety Officer', hours: 'Mon-Fri 9am-6pm' },
        channels: { sms: true, voiceCall: true, pushNotification: true, policeDispatch: false },
      },
    });
    expect(screen.getByRole('link', { name: '112' })).toHaveAttribute('href', 'tel:112');
    expect(screen.getByRole('link', { name: 'safety@example.org' })).toHaveAttribute('href', 'mailto:safety@example.org');
    expect(screen.getByText(/Mon-Fri 9am-6pm/)).toBeInTheDocument();
    // Configured, so the unconfigured warning is gone.
    expect(screen.queryByText(/has not published/i)).toBeNull();
    // The channels that are genuinely on are described positively.
    expect(screen.getByText(/An SMS is sent to your emergency contacts/i)).toBeInTheDocument();
    // But police dispatch is still not claimed.
    expect(container.textContent).toMatch(/does not contact the police/i);
  });

  test('does not claim police dispatch even when every other channel is on', () => {
    panel({
      contacts: {
        configured: true,
        emergency: { available: true, value: '112' },
        safetyOfficer: { available: true, value: '112' },
        channels: { sms: true, voiceCall: true, pushNotification: true, policeDispatch: false },
      },
    });
    // Absence assertion: the positive claim must not render at all.
    expect(screen.queryByText(/Police are dispatched automatically/i)).toBeNull();
    // The honest negative claim is what does render.
    expect(screen.getByText(/does not contact the police/i)).toBeInTheDocument();
  });
});
