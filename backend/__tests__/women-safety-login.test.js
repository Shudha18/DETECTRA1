/**
 * Women Safety sign-in — the second authentication entry point.
 *
 * POST /auth/women-safety/login exists so a woman can sign in with the mobile
 * number she registered with, and so the safety product has a sign-in screen
 * that never asks for an internal role. It is deliberately NOT a second
 * authentication system: the credential check, the bcrypt comparison, the token
 * pair, the throttle and the audit trail are the same code the internal login
 * uses. Only the audience differs.
 *
 * What this suite locks down:
 *
 *  - a mobile number resolves to the real stored account, on the server;
 *  - NO email address is ever synthesised from the number;
 *  - a non-WOMEN_USER account is refused, so the safety sign-in can never mint
 *    an internal session inside the survivor's product;
 *  - unknown identifier, wrong password and wrong role are indistinguishable,
 *    so the endpoint cannot be used to enumerate registered numbers;
 *  - repeated failures are throttled;
 *  - success issues a token pair and records a USER_LOGIN audit event.
 */

jest.mock('../src/models/User', () => ({
  findOne: jest.fn(),
  // Phone resolution deliberately uses find().limit(2) so a duplicate number
  // can be detected instead of silently resolving to whichever document came
  // back first.
  find: jest.fn(),
  create: jest.fn(),
  findById: jest.fn(),
}));

jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../src/services/safetyProfile.service', () => ({
  createForNewUser: jest.fn().mockResolvedValue(undefined),
}));

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-women-login-tests';
process.env.JWT_EXPIRE = '1h';

const authService = require('../src/services/auth.service');
const { ROLES } = require('../src/utils/constants');
const User = require('../src/models/User');
const auditService = require('../src/services/audit.service');

const PASSWORD = 'Safety@123';

function makeUser(overrides = {}) {
  const user = {
    _id: 'user-1',
    name: 'Asha Rao',
    email: 'asha@example.test',
    phone: '+91 98765 43210',
    role: ROLES.WOMEN_USER,
    isActive: true,
    mfaEnabled: false,
    refreshTokens: [],
    toSafeObject() {
      return { _id: this._id, name: this.name, email: this.email, role: this.role };
    },
    save: jest.fn().mockResolvedValue(undefined),
    comparePassword: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
  return user;
}

// Mongoose queries are thenables whose .select() returns another query.
const resolved = (value) => {
  const thenable = {
    select: () => thenable,
    then: (onFulfilled) => Promise.resolve(value).then(onFulfilled),
  };
  return thenable;
};

const found = (value) => ({ select: () => resolved(value), limit: () => resolved(value) });

beforeEach(() => {
  jest.clearAllMocks();
  User.findOne.mockReset();
  User.find.mockReset();
  User.create.mockReset();
  User.findById.mockReset();
});

describe('1. a mobile number resolves to the real stored account', () => {
  test('finds the user by exact stored phone string', async () => {
    User.findOne.mockReturnValue(resolved(makeUser()));
    User.find.mockImplementation(() => found([makeUser()]));
    await authService.loginWomenSafety('+91 98765 43210', PASSWORD);
    expect(User.find).toHaveBeenCalled();
    expect(JSON.stringify(User.find.mock.calls[0][0])).toContain('98765 43210');
  });

  test('matches on digits only, so spacing, punctuation and a country code still work', async () => {
    const seen = [];
    User.find.mockImplementation((query) => {
      seen.push(query);
      return found([makeUser()]);
    });
    User.findOne.mockImplementation((query) => {
      seen.push(query);
      return resolved(makeUser());
    });

    await authService.loginWomenSafety('098765 43210', PASSWORD);
    await authService.loginWomenSafety('9876543210', PASSWORD);

    expect(seen).toHaveLength(2);
    seen.forEach((q) => {
      // Digits-only candidates, never a fabricated email address.
      expect(JSON.stringify(q)).not.toContain('@');
    });
  });

  test('never invents an email address out of the number', async () => {
    User.findOne.mockReturnValue(resolved(makeUser()));
    User.find.mockImplementation(() => found([makeUser()]));
    await authService.loginWomenSafety('9876543210', PASSWORD);

    const query = User.find.mock.calls[0][0];
    const asText = JSON.stringify(query);
    // The classic shortcut would be building "9876543210@women-safety.local"
    // and signing in with it. Nothing resembling that may be queried.
    expect(asText).not.toContain('women-safety.local');
    expect(asText).not.toContain('@');
  });

  test('a number stored WITH separators is still found from an unseparated entry', async () => {
    // THE BUG THIS LOCKS DOWN: stored as "+91 98765 43210", a plain
    // /9876543210$/ suffix does not match because the string ends with a space
    // before "43210". The woman could then only sign in by reproducing the exact
    // spacing we happened to store. The pattern must tolerate one separator
    // between any two digits.
    const queries = [];
    User.find.mockImplementation((query) => {
      queries.push(query);
      return found([makeUser()]);
    });

    await authService.loginWomenSafety('09876543210', PASSWORD);

    const branches = queries[0].$or.map((b) => b.phone);
    const flexible = branches.find((b) => b instanceof RegExp);
    expect(flexible).toBeDefined();
    expect(flexible.test('+91 98765 43210')).toBe(true);
    expect(flexible.test('9876543210')).toBe(true);
    expect(flexible.test('987-654-3210')).toBe(true);
    expect(flexible.test('09876543210')).toBe(true);
    // And it must stay anchored, so it does not match a longer number that
    // merely contains these digits somewhere in the middle.
    expect(flexible.test('+91 98765 43210 55')).toBe(false);
  });

  test('an email identifier is looked up by address', async () => {
    User.findOne.mockReturnValue(resolved(makeUser()));
    User.find.mockImplementation(() => found([makeUser()]));
    await authService.loginWomenSafety('ASHA@example.test', PASSWORD);
    expect(User.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'asha@example.test' })
    );
  });

  test('an identifier with fewer than 7 digits resolves to nobody', async () => {
    await expect(authService.loginWomenSafety('123', PASSWORD)).rejects.toMatchObject({
      statusCode: 401,
    });
    // It must not even attempt a query.
    expect(User.findOne).not.toHaveBeenCalled();
    expect(User.find).not.toHaveBeenCalled();
  });
});

describe('2. the safety sign-in accepts ONLY a WOMEN_USER', () => {
  test('a staff account cannot sign in through the survivor product', async () => {
    const officer = makeUser({ role: ROLES.INVESTIGATION_OFFICER, email: 'io@detectra.test' });
    User.findOne.mockReturnValue(resolved(officer));

    await expect(authService.loginWomenSafety('io@detectra.test', PASSWORD)).rejects.toMatchObject({
      statusCode: 401,
    });
    // Critically, no token was issued and the password was never even compared.
    expect(officer.comparePassword).not.toHaveBeenCalled();
    expect(officer.save).not.toHaveBeenCalled();
  });

  test('every internal role is refused', async () => {
    const internalRoles = [
      ROLES.SUPER_ADMIN,
      ROLES.INVESTIGATION_OFFICER,
      ROLES.SENIOR_OFFICER,
      ROLES.SUPER_OFFICER,
      ROLES.FORENSIC_OFFICER,
      ROLES.LEGAL_OFFICER,
      ROLES.COURT_USER,
      ROLES.AUDITOR,
      ROLES.SAFETY_RESPONDER,
      ROLES.READ_ONLY_OFFICER,
    ];

    for (const role of internalRoles) {
      User.findOne.mockReset();
      const staff = makeUser({ role });
      User.findOne.mockReturnValue(resolved(staff));
      User.find.mockImplementation(() => found([staff]));
      // A DISTINCT identifier per role. Reusing one address would (correctly)
      // trip the brute-force throttle and turn this into a rate-limit test
      // instead of a role-restriction test.
      await expect(
        authService.loginWomenSafety(`${role.toLowerCase()}@detectra.test`, PASSWORD)
      ).rejects.toMatchObject({ statusCode: 401 });
      expect(staff.save).not.toHaveBeenCalled();
    }
  });

  test('the refusal is audited without returning the role to the client', async () => {
    const responder = makeUser({ role: ROLES.SAFETY_RESPONDER });
    User.findOne.mockReturnValue(resolved(responder));
    User.find.mockImplementation(() => found([responder]));
    await expect(authService.loginWomenSafety('x@y.test', PASSWORD)).rejects.toThrow();

    const logged = auditService.log.mock.calls.map((c) => JSON.stringify(c));
    expect(logged.join(' ')).toContain('not_women_user');
  });
});

describe('3. failures are indistinguishable, so numbers cannot be enumerated', () => {
  test('unknown account and wrong password both yield the same 401 and the same message', async () => {
    User.findOne.mockReturnValue(resolved(null));
    User.find.mockImplementation(() => found([]));
    const unknownErr = await authService.loginWomenSafety('9999999999', PASSWORD).catch((e) => e);

    const wrongPw = makeUser({ comparePassword: jest.fn().mockResolvedValue(false) });
    User.findOne.mockReturnValue(resolved(wrongPw));
    User.find.mockImplementation(() => found([wrongPw]));
    const wrongPwErr = await authService.loginWomenSafety('asha@example.test', 'Wrong@123').catch((e) => e);

    expect(unknownErr.statusCode).toBe(wrongPwErr.statusCode);
    expect(unknownErr.message).toBe(wrongPwErr.message);

    const legal = makeUser({ role: ROLES.LEGAL_OFFICER });
    User.findOne.mockReturnValue(resolved(legal));
    User.find.mockImplementation(() => found([legal]));
    const wrongRoleErr = await authService.loginWomenSafety('legal@detectra.test', PASSWORD).catch((e) => e);
    // Same message again, so the response cannot reveal that the number IS
    // registered and simply belongs to a different kind of account.
    expect(wrongRoleErr.message).toBe(unknownErr.message);
  });

  test('a deactivated account is refused without leaking that it exists', async () => {
    const inactive = makeUser({ isActive: false });
    User.findOne.mockReturnValue(resolved(inactive));
    User.find.mockImplementation(() => found([inactive]));
    await expect(authService.loginWomenSafety('asha@example.test', PASSWORD)).rejects.toMatchObject({
      statusCode: 401,
    });
  });
});

describe('4. a successful safety sign-in issues the same token pair as the internal login', () => {
  test('returns a token, a refresh token and a safe user object', async () => {
    const user = makeUser();
    User.findOne.mockReturnValue(resolved(user));
    User.find.mockImplementation(() => found([user]));

    const result = await authService.loginWomenSafety('+91 98765 43210', PASSWORD);

    expect(result.token).toEqual(expect.any(String));
    expect(result.refreshToken).toEqual(expect.any(String));
    expect(result.user.role).toBe(ROLES.WOMEN_USER);
    // toSafeObject() strips the password hash.
    expect(result.user.password).toBeUndefined();
    expect(user.save).toHaveBeenCalled();
  });

  test('records a USER_LOGIN audit event tagged with the surface', async () => {
    User.findOne.mockReturnValue(resolved(makeUser()));
    User.find.mockImplementation(() => found([makeUser()]));
    await authService.loginWomenSafety('asha@example.test', PASSWORD);

    const logged = auditService.log.mock.calls.map((c) => JSON.stringify(c));
    expect(logged.join(' ')).toContain('women_safety');
  });

  test('rotates the refresh token list rather than growing it forever', async () => {
    const user = makeUser({ refreshTokens: ['a', 'b', 'c', 'd', 'e', 'f'] });
    User.findOne.mockReturnValue(resolved(user));
    User.find.mockImplementation(() => found([user]));
    await authService.loginWomenSafety('asha@example.test', PASSWORD);
    expect(user.refreshTokens.length).toBeLessThanOrEqual(6);
  });
});

describe('5. repeated failures are throttled', () => {
  test('enough wrong passwords produce a 429 rather than unlimited attempts', async () => {
    const target = makeUser({ comparePassword: jest.fn().mockResolvedValue(false) });
    User.findOne.mockReturnValue(resolved(target));
    User.find.mockImplementation(() => found([target]));

    let sawThrottle = false;
    for (let i = 0; i < 12; i += 1) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await authService.loginWomenSafety('throttle-target@example.test', 'wrong-password');
      } catch (err) {
        if (err.statusCode === 429) {
          sawThrottle = true;
          break;
        }
      }
    }
    expect(sawThrottle).toBe(true);
  }, 20000);
  test('a duplicate number is refused instead of signing in the wrong woman', async () => {
    // `phone` is not unique. Two accounts can hold the same number, and taking
    // the first document would hand one of them the other's account. This is
    // the worst outcome this endpoint could produce, so an ambiguous match must
    // fail exactly like an unknown number.
    const first = makeUser({ name: 'Asha', phone: '+91 98765 43210' });
    const second = makeUser({ name: 'Meera', phone: '09876543210' });
    User.find.mockImplementation(() => found([first, second]));
    User.findOne.mockReturnValue(resolved(null));

    await expect(authService.loginWomenSafety('9876543210', PASSWORD)).rejects.toMatchObject({
      statusCode: 401,
    });
    // Neither account's password was even compared.
    expect(first.comparePassword).not.toHaveBeenCalled();
    expect(second.comparePassword).not.toHaveBeenCalled();
    expect(first.save).not.toHaveBeenCalled();
    expect(second.save).not.toHaveBeenCalled();
  });

  test('reformatting the same number does not buy a fresh set of attempts', async () => {
    const target = makeUser({ comparePassword: jest.fn().mockResolvedValue(false) });
    User.findOne.mockReturnValue(resolved(target));
    User.find.mockImplementation(() => found([target]));

    let sawThrottle = false;
    // Five spellings of one and the same subscriber number. If the throttle key
    // used the raw string, each spelling would get its own counter and none of
    // them would ever hit the limit.
    const spellings = [
      '9876543210',
      '+91 98765 43210',
      '09876543210',
      '987-654-3210',
      '+91-98765-43210',
    ];

    for (let i = 0; i < spellings.length * 2; i += 1) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await authService.loginWomenSafety(spellings[i % spellings.length], 'wrong-password');
      } catch (err) {
        if (err.statusCode === 429) {
          sawThrottle = true;
          break;
        }
      }
    }
    expect(sawThrottle).toBe(true);
  }, 20000);
});
