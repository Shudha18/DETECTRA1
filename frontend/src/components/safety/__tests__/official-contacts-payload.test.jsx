/**
 * OfficialContactsPanel must agree with the real /safety-profile/official-contacts
 * payload.
 *
 * The panel read `contacts.channels`, but the server returns that object as
 * `externalDispatch`. Against a real payload `contacts.channels` was undefined,
 * so the entire "What happens when you raise SOS" section was skipped and the
 * screen never said whether an SMS, a phone call, a push or a police dispatch
 * would be sent. Nothing failed visibly: the panel simply said less than it
 * should, on the one screen where a woman decides whether pressing SOS will
 * actually summon help.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import OfficialContactsPanel from '../OfficialContactsPanel';

// Captured verbatim from the live endpoint on an unconfigured deployment.
const REAL_UNCONFIGURED_PAYLOAD = {
  emergency: {
    configured: false,
    number: null,
    label: null,
    integration: 'NONE',
    unavailableMessage: 'Emergency contact number is not configured.',
  },
  safetyOfficer: {
    configured: false,
    contact: null,
    label: null,
    availability: null,
    responderDirectory: false,
    unavailableMessage: 'Women Safety Officer contact is not configured.',
  },
  externalDispatch: {
    sms: false,
    voiceCall: false,
    pushNotification: false,
    policeDispatch: false,
    message: 'Sending SOS records your request in DETECTRA. It does not call or text anyone automatically.',
  },
};

describe('OfficialContactsPanel against the real API payload', () => {
  test('renders the "what happens when you raise SOS" section', () => {
    render(<OfficialContactsPanel contacts={REAL_UNCONFIGURED_PAYLOAD} />);
    expect(screen.getByText(/what happens when you raise sos/i)).toBeInTheDocument();
  });

  test('states plainly that no SMS is sent', () => {
    render(<OfficialContactsPanel contacts={REAL_UNCONFIGURED_PAYLOAD} />);
    expect(screen.getByText(/not sent an sms/i)).toBeInTheDocument();
  });

  test('states plainly that no automatic phone call is placed', () => {
    render(<OfficialContactsPanel contacts={REAL_UNCONFIGURED_PAYLOAD} />);
    expect(screen.getByText(/no phone call is placed automatically/i)).toBeInTheDocument();
  });

  test('states plainly that DETECTRA does not contact the police', () => {
    render(<OfficialContactsPanel contacts={REAL_UNCONFIGURED_PAYLOAD} />);
    expect(screen.getByText(/does not contact the police for you/i)).toBeInTheDocument();
  });

  test('never implies an SMS or call went out on an unconfigured deployment', () => {
    const { container } = render(<OfficialContactsPanel contacts={REAL_UNCONFIGURED_PAYLOAD} />);
    expect(container.textContent).not.toMatch(/an sms is sent to your emergency contacts/i);
    expect(container.textContent).not.toMatch(/a phone call is placed to your emergency contacts/i);
    expect(container.textContent).not.toMatch(/police are dispatched automatically/i);
  });

  test('reports a configured channel truthfully when one IS available', () => {
    render(
      <OfficialContactsPanel
        contacts={{
          ...REAL_UNCONFIGURED_PAYLOAD,
          externalDispatch: { ...REAL_UNCONFIGURED_PAYLOAD.externalDispatch, sms: true },
        }}
      />
    );
    expect(screen.getByText(/an sms is sent to your emergency contacts/i)).toBeInTheDocument();
    expect(screen.queryByText(/not sent an sms/i)).not.toBeInTheDocument();
  });

  test('shows the unconfigured notice instead of a placeholder number', () => {
    render(<OfficialContactsPanel contacts={REAL_UNCONFIGURED_PAYLOAD} />);
    expect(screen.getByText(/has not published a DETECTRA emergency number or officer contact yet/i)).toBeInTheDocument();
    expect(screen.queryByText(/\+91|112|100/)).not.toBeInTheDocument();
  });
});
