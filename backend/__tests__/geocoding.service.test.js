// Reverse-geocoding provider contract (OpenStreetMap Nominatim).
//
// The rule under test is the one the whole feature depends on: coordinates go
// in, and only what the provider actually returned comes out. There is no key
// to miss, so "not available" is only the explicit kill switch. No result ->
// an honest "no address". Rate limiting / outage -> an honest, retryable
// failure. Never a fabricated street, city, PIN or country.

const geocodingService = require('../src/services/geocoding.service');

const jsonResponse = (body, status = 200) => ({
  status,
  json: jest.fn().mockResolvedValue(body),
});

const BHOGPUR = {
  place_id: 123456,
  display_name: 'Bhogpur, Hoshiarpur, Punjab, 144201, India',
  address: {
    suburb: 'Bhogpur',
    city: 'Bhogpur',
    county: 'Hoshiarpur',
    state_district: 'Hoshiarpur',
    state: 'Punjab',
    postcode: '144201',
    country: 'India',
    country_code: 'in',
  },
};

beforeEach(() => {
  delete process.env.GEOCODING_ENABLED;
  delete process.env.NOMINATIM_BASE_URL;
  delete process.env.NOMINATIM_USER_AGENT;
  process.env.NOMINATIM_MIN_INTERVAL_MS = '0';
  process.env.NOMINATIM_CACHE_TTL_MS = String(24 * 60 * 60 * 1000);
  geocodingService.resetForTests();
  global.fetch = jest.fn();
});

afterAll(() => {
  delete process.env.NOMINATIM_MIN_INTERVAL_MS;
  delete process.env.NOMINATIM_CACHE_TTL_MS;
  delete global.fetch;
});

describe('configuration (no key required)', () => {
  test('is configured out of the box, with no API key present', async () => {
    expect(geocodingService.isConfigured()).toBe(true);
    global.fetch.mockResolvedValue(jsonResponse(BHOGPUR));
    const result = await geocodingService.reverseGeocode({ lat: 31.26784, lng: 75.70297 });
    expect(result.configured).toBe(true);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test('the explicit kill switch disables the feature honestly', async () => {
    process.env.GEOCODING_ENABLED = 'false';
    expect(geocodingService.isConfigured()).toBe(false);
    const result = await geocodingService.reverseGeocode({ lat: 31.26784, lng: 75.70297 });
    expect(result).toEqual({
      ok: false,
      configured: false,
      reason: geocodingService.NOT_CONFIGURED_MESSAGE,
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe('coordinate validation', () => {
  test('rejects out-of-range and non-finite coordinates without calling the provider', async () => {
    for (const bad of [
      { lat: 91, lng: 0 },
      { lat: -91, lng: 0 },
      { lat: 0, lng: 181 },
      { lat: NaN, lng: 0 },
      { lat: 31.26784, lng: undefined },
    ]) {
      // eslint-disable-next-line no-await-in-loop
      const result = await geocodingService.reverseGeocode(bad);
      expect(result.ok).toBe(false);
      expect(result.reason).toMatch(/valid coordinates/i);
    }
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe('policy compliance', () => {
  test('calls the Nominatim reverse endpoint with an identifying User-Agent', async () => {
    global.fetch.mockResolvedValue(jsonResponse(BHOGPUR));
    await geocodingService.reverseGeocode({ lat: 31.26784, lng: 75.70297 });

    const [calledUrl, options] = global.fetch.mock.calls[0];
    expect(calledUrl).toMatch(/nominatim\.openstreetmap\.org\/reverse/);
    expect(calledUrl).toMatch(/lat=31\.26784/);
    expect(calledUrl).toMatch(/lon=75\.70297/);
    expect(calledUrl).toMatch(/format=jsonv2/);
    expect(calledUrl).toMatch(/addressdetails=1/);
    // A descriptive agent, not the default fetch UA.
    expect(options.headers['User-Agent']).toMatch(/DETECTRA/);
  });

  test('honours a custom User-Agent and self-hosted base URL', async () => {
    process.env.NOMINATIM_USER_AGENT = 'MyOrg/2.0 (ops@myorg.test)';
    process.env.NOMINATIM_BASE_URL = 'https://nominatim.myorg.test/';
    global.fetch.mockResolvedValue(jsonResponse(BHOGPUR));

    await geocodingService.reverseGeocode({ lat: 31.26784, lng: 75.70297 });

    const [calledUrl, options] = global.fetch.mock.calls[0];
    expect(calledUrl).toMatch(/^https:\/\/nominatim\.myorg\.test\/reverse\?/);
    expect(options.headers['User-Agent']).toBe('MyOrg/2.0 (ops@myorg.test)');
  });

  test('caches a resolved point so a repeat never re-hits the service', async () => {
    global.fetch.mockResolvedValue(jsonResponse(BHOGPUR));
    const first = await geocodingService.reverseGeocode({ lat: 31.26784, lng: 75.70297 });
    const second = await geocodingService.reverseGeocode({ lat: 31.26784, lng: 75.70297 });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  test('spaces concurrent requests by at least the configured interval', async () => {
    process.env.NOMINATIM_MIN_INTERVAL_MS = '150';
    global.fetch.mockResolvedValue(jsonResponse(BHOGPUR));

    const startedAt = Date.now();
    await Promise.all([
      geocodingService.reverseGeocode({ lat: 1.1, lng: 2.2 }),
      geocodingService.reverseGeocode({ lat: 3.3, lng: 4.4 }),
    ]);
    const elapsed = Date.now() - startedAt;

    expect(global.fetch).toHaveBeenCalledTimes(2);
    // The second request must not start before the interval has elapsed.
    expect(elapsed).toBeGreaterThanOrEqual(140);
  });
});

describe('successful reverse geocoding', () => {
  test('maps the real components and never invents a missing one', async () => {
    global.fetch.mockResolvedValue(jsonResponse(BHOGPUR));

    const result = await geocodingService.reverseGeocode({ lat: 31.26784, lng: 75.70297 });
    expect(result.ok).toBe(true);
    expect(result.configured).toBe(true);
    expect(result.resolved).toBe(true);
    expect(result.lat).toBe(31.26784);
    expect(result.lng).toBe(75.70297);
    expect(result.formattedAddress).toMatch(/Bhogpur/);
    expect(result.components).toEqual({
      sublocality: 'Bhogpur',
      locality: 'Bhogpur',
      district: 'Hoshiarpur',
      state: 'Punjab',
      postalCode: '144201',
      country: 'India',
    });
    // No fabricated fields.
    expect(result.components.streetNumber).toBeUndefined();
    expect(result.components.route).toBeUndefined();
  });

  test('a location with only some components invents none of the missing ones', () => {
    const components = geocodingService.extractAddressComponents({
      display_name: 'Somewhere, Wonderland',
      address: { country: 'Wonderland' },
    });
    expect(components).toEqual({ country: 'Wonderland' });
    expect(components.postalCode).toBeUndefined();
    expect(components.state).toBeUndefined();
    expect(components.locality).toBeUndefined();
  });

  test('"no address for these coordinates" is an honest non-result, not a failure', async () => {
    global.fetch.mockResolvedValue(jsonResponse({ error: 'Unable to geocode' }, 404));
    const result = await geocodingService.reverseGeocode({ lat: 0.5, lng: 0.5 });
    expect(result.ok).toBe(true);
    expect(result.resolved).toBe(false);
    expect(result.formattedAddress).toBeNull();
    expect(result.components).toEqual({});
  });
});

describe('upstream failures are reported, never faked', () => {
  test('HTTP 429 becomes a retryable "too many requests" with no address', async () => {
    global.fetch.mockResolvedValue(jsonResponse({ error: 'rate limited' }, 429));
    const result = await geocodingService.reverseGeocode({ lat: 31.26784, lng: 75.70297 });
    expect(result.ok).toBe(false);
    expect(result.configured).toBe(true);
    expect(result.formattedAddress).toBeUndefined();
    expect(result.reason).toMatch(/too many requests/i);
    // Failures are not cached, so a retry really retries.
    global.fetch.mockResolvedValue(jsonResponse(BHOGPUR));
    const retry = await geocodingService.reverseGeocode({ lat: 31.26784, lng: 75.70297 });
    expect(retry.ok).toBe(true);
  });

  test('HTTP 403 is reported as refused, with no address', async () => {
    global.fetch.mockResolvedValue(jsonResponse({ error: 'forbidden' }, 403));
    const result = await geocodingService.reverseGeocode({ lat: 31.26784, lng: 75.70297 });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/refused/i);
  });

  test('a network error becomes a retryable failure with no address', async () => {
    global.fetch.mockRejectedValue(new Error('ECONNREFUSED'));
    const result = await geocodingService.reverseGeocode({ lat: 31.26784, lng: 75.70297 });
    expect(result.ok).toBe(false);
    expect(result.configured).toBe(true);
    expect(result.formattedAddress).toBeUndefined();
    expect(result.reason).toMatch(/try again/i);
  });

  test('an unreadable response is a failure, not a fabricated address', async () => {
    global.fetch.mockResolvedValue({ status: 200, json: jest.fn().mockRejectedValue(new Error('bad json')) });
    const result = await geocodingService.reverseGeocode({ lat: 31.26784, lng: 75.70297 });
    expect(result.ok).toBe(false);
    expect(result.formattedAddress).toBeUndefined();
  });
});
