// Real Mongoose schema validation for SafeJourney.
//
// These exist because the rest of the Module 9 suite mocks the model, and a
// mock cannot tell you whether a value the service writes is actually ACCEPTED
// by the schema. That gap was not theoretical: `stillTravelling` wrote
// `method: 'STILL_TRAVELLING'` into a check-in for months of green unit tests
// while every real save would have thrown a ValidationError. A service test
// proves the code path runs; only this proves it can persist.
//
// No database is required: `validateSync()` runs the same validators `save()`
// runs.

const SafeJourney = require('../src/models/SafeJourney');

const valid = () => ({
  userId: '507f1f77bcf86cd799439011',
  journeyId: 'journey-uuid-1',
  destination: 'Andheri station',
});

const errorAt = (err, path) => {
  if (!err) return null;
  return (err.errors || {})[path] ? err.errors[path].message : null;
};

describe('SafeJourney schema accepts what the services write', () => {
  test('a plain journey is valid', () => {
    expect(new SafeJourney(valid()).validateSync()).toBeUndefined();
  });

  // Every one of these is written by a real service method. If a method invents
  // a value the schema does not allow, the journey cannot be saved at all.
  test.each([
    ['MANUAL', 'checkInJourney'],
    ['AUTOMATIC', 'the automatic check-in path'],
    ['STILL_TRAVELLING', 'stillTravelling'],
    ['COMPLETED', 'completeJourney final position'],
  ])('check-in method %s (%s) is accepted', (method) => {
    const j = new SafeJourney({
      ...valid(),
      checkIns: [{ at: new Date('2026-03-04T19:50:00.000Z'), lat: 19.21, lng: 72.84, accuracy: 14, method }],
    });
    expect(j.validateSync()).toBeUndefined();
    expect(j.checkIns[0].method).toBe(method);
  });

  test('an invented check-in method is still rejected', () => {
    const j = new SafeJourney({ ...valid(), checkIns: [{ method: 'WHATEVER' }] });
    expect(errorAt(j.validateSync(), 'checkIns.0.method')).toMatch(/not a valid enum value/);
  });

  test('every status the lifecycle can set is accepted', () => {
    for (const status of [
      'ACTIVE',
      'ON_TRACK',
      'CHECKED_IN',
      'DELAYED',
      'USER_FEELS_UNSAFE',
      'COMPLETED',
      'ABORTED',
      'MISSED_CHECK_IN',
      'EXPIRED',
    ]) {
      const j = new SafeJourney({ ...valid(), status });
      expect(j.validateSync()).toBeUndefined();
    }
  });

  test('completion fields persist together without conflict', () => {
    // What completeJourney leaves on the document.
    const j = new SafeJourney({
      ...valid(),
      status: 'COMPLETED',
      startedAt: new Date('2026-03-04T19:20:00.000Z'),
      completedAt: new Date('2026-03-04T19:50:00.000Z'),
      nextCheckInAt: null,
      overdueAt: new Date('2026-03-04T19:41:00.000Z'),
      checkIns: [{ at: new Date('2026-03-04T19:50:00.000Z'), lat: 19.21, lng: 72.84, method: 'COMPLETED' }],
    });
    const err = j.validateSync();
    expect(err).toBeUndefined();
    // Latency history is kept, and monitoring is off.
    expect(j.overdueAt).toEqual(new Date('2026-03-04T19:41:00.000Z'));
    expect(j.nextCheckInAt).toBeNull();
  });

  test('the grace period and lateness fields accept the ranges the service writes', () => {
    const j = new SafeJourney({
      ...valid(),
      delayThresholdMinutes: 5,
      overdueAt: new Date('2026-03-04T19:41:00.000Z'),
      delayedAt: new Date('2026-03-04T19:46:00.000Z'),
      delayMinutes: 6,
    });
    expect(j.validateSync()).toBeUndefined();
  });

  test('an out-of-range grace period is refused rather than silently clamped', () => {
    // The service clamps before it saves, so this should never be produced; the
    // schema refusing it is the second line of defence.
    const j = new SafeJourney({ ...valid(), delayThresholdMinutes: 999 });
    expect(errorAt(j.validateSync(), 'delayThresholdMinutes')).toBeTruthy();
  });
});
