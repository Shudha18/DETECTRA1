/**
 * The home address field on the safety-profile onboarding step.
 *
 * This exists because of a specific failure. The server rejects an address line
 * longer than the limit, but it used to answer "Enter a valid home address."
 * That is simply the wrong story: a 400-character paste is a perfectly good
 * address that is only too long, and the message sent her away to retype
 * something that was already correct.
 *
 * So the limit is enforced in the browser as well, with a message that names
 * the limit, and the field is wired to it for assistive tech. The server still
 * validates; this only means she finds out before a round trip.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { act } from '@testing-library/react';
import WomenSafetySetupPage from '../WomenSafetySetupPage';

// The page's chrome (shell, progress steps, privacy notice, phone panel) needs
// a whole auth context and router. None of it is what this test is about, so it
// is stubbed out and the address step is rendered on its own.
jest.mock('../../../components/safety/WomenSafetyPageShell', () => ({
  __esModule: true,
  default: ({ children }) => <div>{children}</div>,
}));
jest.mock('../../../components/safety/SafetyProgressSteps', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../../components/safety/SafetyPrivacyNotice', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../../components/safety/PhoneVerificationPanel', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('../../../hooks/useAuth', () => () => ({
  user: null,
  loading: false,
  isWomenUser: () => true,
  getDashboardPath: () => '/women-safety/home',
}));
jest.mock('../../../services/safetyProfile.service', () => ({
  __esModule: true,
  default: {
    getOnboarding: jest.fn(),
    completeStep: jest.fn(),
    getPhoneVerificationSupport: jest.fn(),
    startPhoneVerification: jest.fn(),
  },
}));

const HOME_ADDRESS_LINE_MAX = 300;

describe('home address length guard', () => {
  test('the input advertises the same limit the server enforces', async () => {
    const service = require('../../../services/safetyProfile.service').default;
    service.getOnboarding.mockResolvedValue({ data: { data: { currentStep: 'SAFETY_PROFILE', completed: false, steps: [] } } });

    await act(async () => {
      render(<WomenSafetySetupPage />);
    });

    const input = await screen.findByLabelText(/home address/i);
    expect(input).toHaveAttribute('maxlength', String(HOME_ADDRESS_LINE_MAX));
  });

  test('a normal address is still accepted, so the guard does not block real input', async () => {
    const service = require('../../../services/safetyProfile.service').default;
    service.getOnboarding.mockResolvedValue({ data: { data: { currentStep: 'SAFETY_PROFILE', completed: false, steps: [] } } });

    await act(async () => {
      render(<WomenSafetySetupPage />);
    });

    const input = await screen.findByLabelText(/home address/i);
    const save = screen.getByRole('button', { name: /save|continue/i });

    // Empty: the button stays disabled, so the server is never asked to reject
    // an empty address in the first place.
    expect(save).toBeDisabled();

    fireEvent.change(input, { target: { value: '12 Marine Drive, Apt 4B' } });
    await waitFor(() => expect(save).toBeEnabled());
  });

  test('the over-long copy names the limit and never reuses the old wording', async () => {
    const service = require('../../../services/safetyProfile.service').default;
    service.getOnboarding.mockResolvedValue({ data: { data: { currentStep: 'SAFETY_PROFILE', completed: false, steps: [] } } });

    await act(async () => {
      render(<WomenSafetySetupPage />);
    });

    // Drive the component past the limit directly, because maxLength is what
    // stops the paste in a real browser; the hint is the backstop for state
    // set any other way.
    const input = await screen.findByLabelText(/home address/i);
    fireEvent.change(input, { target: { value: 'A'.repeat(HOME_ADDRESS_LINE_MAX + 1) } });

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(
      new RegExp(`${HOME_ADDRESS_LINE_MAX} characters or fewer`)
    ));
    expect(screen.getByRole('alert')).not.toHaveTextContent(/enter a valid home address/i);
    expect(screen.getByRole('button', { name: /save|continue/i })).toBeDisabled();
  });

  test('a server field error is shown, not the bare words "Validation failed"', async () => {
    const service = require('../../../services/safetyProfile.service').default;
    service.getOnboarding.mockResolvedValue({ data: { data: { currentStep: 'SAFETY_PROFILE', completed: false, steps: [] } } });
    service.completeStep.mockRejectedValue({
      response: {
        data: {
          message: 'Validation failed',
          errors: [{ msg: 'Home address is required', path: 'homeAddress.addressLine' }],
        },
      },
    });

    await act(async () => {
      render(<WomenSafetySetupPage />);
    });

    const input = await screen.findByLabelText(/home address/i);
    fireEvent.change(input, { target: { value: '12 Marine Drive' } });
    fireEvent.click(screen.getByRole('button', { name: /save|continue/i }));

    // The field-level reason is what tells her what to change. Showing the
    // envelope's "Validation failed" would tell her nothing.
    const alert = await screen.findByText('Home address is required');
    expect(alert).toBeInTheDocument();
    expect(screen.queryByText('Validation failed')).not.toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ *
 * Step 1 -> Step 2 hand-over.
 *
 * A brand new woman could never leave Step 1. The "Continue to safety
 * profile" button called the SAFETY_PROFILE handler, which posted the
 * (not-yet-rendered, therefore empty) address; the server correctly answered
 * 400 "Home address is required" and the wizard stayed put forever.
 *
 * The step indicator still reads ACCOUNT afterwards, because the server
 * derives the step from real saved data and there is no address yet. So the
 * hand-over has to be tracked locally, while the server keeps refusing to
 * record progress that the data does not support.
 * ------------------------------------------------------------------ */
describe('onboarding step 1 hands over to the address step', () => {
  const service = require('../../../services/safetyProfile.service').default;

  beforeEach(() => {
    jest.clearAllMocks();
    // The server's honest answer: the account is confirmed, but with no saved
    // address the derived step is still ACCOUNT.
    service.getOnboarding.mockResolvedValue({
      data: { data: { currentStep: 'ACCOUNT', completed: false, steps: [] } },
    });
    service.getPhoneVerificationSupport.mockResolvedValue({ data: { data: { available: false } } });
  });

  test('the step 1 button confirms ACCOUNT and never posts an empty SAFETY_PROFILE', async () => {
    service.completeStep.mockResolvedValue({ data: { data: { currentStep: 'ACCOUNT', completed: false, steps: [] } } });

    await act(async () => {
      render(<WomenSafetySetupPage />);
    });

    const continueBtn = await screen.findByRole('button', { name: /continue to safety profile/i });
    await act(async () => {
      fireEvent.click(continueBtn);
    });

    expect(service.completeStep).toHaveBeenCalledTimes(1);
    expect(service.completeStep).toHaveBeenCalledWith('ACCOUNT');
    // The regression itself: the empty address must never be submitted.
    expect(service.completeStep).not.toHaveBeenCalledWith(
      'SAFETY_PROFILE',
      expect.objectContaining({ homeAddress: expect.objectContaining({ addressLine: '' }) })
    );
  });

  test('after confirming, the address step is actually shown', async () => {
    service.completeStep.mockResolvedValue({ data: { data: { currentStep: 'ACCOUNT', completed: false, steps: [] } } });

    await act(async () => {
      render(<WomenSafetySetupPage />);
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: /continue to safety profile/i }));
    });

    // Step 2 and its address field are now on screen.
    expect(await screen.findByLabelText(/home address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/home address/i)).toHaveAttribute('maxlength', String(HOME_ADDRESS_LINE_MAX));
  });

  test('a failing step-1 confirmation does not advance the wizard', async () => {
    service.completeStep.mockRejectedValue({ response: { data: { message: 'Validation failed' } } });

    await act(async () => {
      render(<WomenSafetySetupPage />);
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: /continue to safety profile/i }));
    });

    // Still on step 1, and the reason is shown rather than swallowed.
    expect(screen.queryByLabelText(/home address/i)).not.toBeInTheDocument();
    expect(await screen.findByText(/validation failed/i)).toBeInTheDocument();
  });
});
