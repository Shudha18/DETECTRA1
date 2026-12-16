// Route contract for the address-lookup endpoint.
//
// Pins down three things the Safe Journey screen relies on:
//   1. an anonymous caller is refused (401);
//   2. a malformed coordinate never reaches the provider (400);
//   3. a WOMEN_USER is allowed through — the endpoint is part of her personal
//      safety surface, not the internal platform — and the service's honest
//      payload (configured / resolved / address) is passed through unchanged.

process.env.JWT_SECRET = 'ci-geo-route-secret';

jest.mock('../src/services/audit.service', () => ({
  log: jest.fn().mockResolvedValue(undefined),
  logNoWait: jest.fn(),
  getLogs: jest.fn().mockResolvedValue({ logs: [], pagination: { total: 0 } }),
  verifyIntegrity: jest.fn().mockResolvedValue({ ok: true }),
}));

jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
}));

jest.mock('../src/services/geocoding.service', () => ({
  reverseGeocode: jest.fn(),
  isConfigured: jest.fn(),
  NOT_CONFIGURED_MESSAGE: 'Address lookup is not configured. You can retry or enter your location manually.',
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../src/models/User');
const geocodingService = require('../src/services/geocoding.service');
const { ROLES, ROLE_PERMISSIONS } = require('../src/utils/constants');

describe('Address lookup route: HTTP contract', () => {
  let app;
  const authed = (role) => {
    const token = jwt.sign({ id: `user-${role}` }, process.env.JWT_SECRET, { algorithm: 'HS256' });
    User.findById.mockReturnValue({
      select: jest.fn().mockResolvedValue({
        role,
        permissions: ROLE_PERMISSIONS[role] || [],
        isActive: true,
      }),
    });
    return token;
  };

  beforeAll(() => {
    app = require('../src/app');
  });

  beforeEach(() => {
    jest.clearAllMocks();
    User.findById.mockReset();
  });

  test('anonymous caller → 401 and the provider is never called', async () => {
    const res = await request(app).get('/api/v1/geo/reverse?lat=19.07&lng=72.87');
    expect(res.status).toBe(401);
    expect(geocodingService.reverseGeocode).not.toHaveBeenCalled();
  });

  test('non-numeric coordinates → 400 before the provider runs', async () => {
    const token = authed(ROLES.WOMEN_USER);
    for (const qs of ['lat=abc&lng=72.87', 'lat=19.07', 'lat=91&lng=72.87', 'lat=19.07&lng=181']) {
      // eslint-disable-next-line no-await-in-loop
      const res = await request(app)
        .get(`/api/v1/geo/reverse?${qs}`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(400);
    }
    expect(geocodingService.reverseGeocode).not.toHaveBeenCalled();
  });

  test('a WOMEN_USER is allowed and receives the resolved address', async () => {
    const token = authed(ROLES.WOMEN_USER);
    geocodingService.reverseGeocode.mockResolvedValue({
      ok: true,
      configured: true,
      resolved: true,
      lat: 19.1136,
      lng: 72.8697,
      formattedAddress: 'Andheri East, Mumbai, Maharashtra, India',
      components: { locality: 'Mumbai', state: 'Maharashtra', country: 'India' },
    });

    const res = await request(app)
      .get('/api/v1/geo/reverse?lat=19.1136&lng=72.8697')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.formattedAddress).toMatch(/Mumbai/);
    // Coordinates reach the provider as numbers, not strings.
    expect(geocodingService.reverseGeocode).toHaveBeenCalledWith({ lat: 19.1136, lng: 72.8697 });
  });

  test('a missing key is passed through as an honest, non-error payload', async () => {
    const token = authed(ROLES.WOMEN_USER);
    geocodingService.reverseGeocode.mockResolvedValue({
      ok: false,
      configured: false,
      reason: geocodingService.NOT_CONFIGURED_MESSAGE,
    });

    const res = await request(app)
      .get('/api/v1/geo/reverse?lat=19.07&lng=72.87')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.configured).toBe(false);
    expect(res.body.data.reason).toMatch(/not configured/i);
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });
});
