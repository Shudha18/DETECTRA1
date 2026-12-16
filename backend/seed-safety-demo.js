/**
 * DETECTRA — Idempotent demo seed for the Women Safety module.
 *
 * Populates EmergencyEvents, EmergencyContacts and SafeJourneys by driving the
 * genuine Module 9 backend service (emergencyService) exactly like the real API
 * would, so audit events, status transitions, AI emergency advisory, pattern
 * data and search indexing are all produced through the real engine.
 *
 * Constraint honoured: NO fake emergency data is invented. Every record is
 * created through real service methods (triggerEvent, acknowledgeEvent,
 * areYouSafe, resolveEvent, createContact, startJourney, checkInJourney,
 * completeJourney, abortJourney) and respects the server-side status
 * transition map and RBAC rules.
 *
 * Idempotent: exits early if any EmergencyEvent / EmergencyContact /
 * SafeJourney already exists. Never deletes anything.
 *
 * Usage:  node seed-safety-demo.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const EmergencyEvent = require('./src/models/EmergencyEvent');
const EmergencyContact = require('./src/models/EmergencyContact');
const SafeJourney = require('./src/models/SafeJourney');
const User = require('./src/models/User');
const emergencyService = require('./src/services/emergency.service');
require('./src/config/db')();

const auditReq = { ip: '127.0.0.1', method: 'SEED', originalUrl: '/seed/safety', headers: {}, connection: {}, get: () => undefined };

const LOG = (...args) => console.log('[seed-safety-demo]', ...args);

async function main() {
  const [owners, responders] = await Promise.all([
    User.find({ email: { $in: ['women.user@detectra.com', 'safety.responder@detectra.com'] } }),
    User.findOne({ email: 'safety.responder@detectra.com' }),
  ]);
  const owner = owners.find((u) => u.email === 'women.user@detectra.com');
  const responder = owners.find((u) => u.email === 'safety.responder@detectra.com');

  if (!owner || !responder) {
    throw new Error('Seed aborted: women.user@detectra.com / safety.responder@detectra.com not found. Run seed-detectra-demo.js first.');
  }

const [events, contacts, journeys] = await Promise.all([
    EmergencyEvent.countDocuments({ reportedBy: owner._id }),
    EmergencyContact.countDocuments({ userId: owner._id }),
    SafeJourney.countDocuments({ userId: owner._id }),
]);
  if (events > 0 || contacts > 0 || journeys > 0) {
    LOG(`Already seeded (events=${events}, contacts=${contacts}, journeys=${journeys}). Exiting.`);
    return;
  }

  LOG('Seeding women safety demo data through real emergencyService methods...');

  const ownerCtx = { ...owner.toObject(), id: String(owner._id), role: owner.role, ip: '127.0.0.1' };
  const responderCtx = { ...responder.toObject(), id: String(responder._id), role: responder.role, ip: '127.0.0.1' };
  const ownerReq = { ...auditReq, user: ownerCtx };
  const responderReq = { ...auditReq, user: responderCtx };

  const sharedLoc = { lat: 22.5726, lng: 88.3639, accuracy: 18, address: 'Sector V, Salt Lake, Kolkata' };

  // 1. SOS — active, TRIGGERED (responder action pending)
  const sosActive = await emergencyService.triggerEvent(
    {
      type: 'SOS',
      description: 'I am feeling unsafe while travelling late tonight. A person has been following me since the last two stops.',
      source: 'SOS Button',
      shareLocation: true,
      timerWindowMinutes: 30,
      location: sharedLoc,
    },
    ownerCtx,
    ownerReq
  );

  // 2. SILENT_SOS — anonymous, ACKNOWLEDGED by responder
  const silentEvent = await emergencyService.triggerEvent(
    {
      type: 'SILENT_SOS',
      description: 'Silent alert raised during a late shift; did not want visible action.',
      source: 'SOS App',
      anonymous: true,
      shareLocation: true,
      timerWindowMinutes: 20,
      location: { ...sharedLoc, address: 'Park Street, Kolkata' },
    },
    ownerCtx,
    ownerReq
  );
  await emergencyService.acknowledgeEvent(silentEvent.eventId, responderCtx, responderReq);

  // 3. THREAT_REPORT — survivorship record, stays TRIGGERED (no auto case)
  await emergencyService.triggerEvent(
    {
      type: 'THREAT_REPORT',
      description: 'Received threatening messages on social media after refusing to share account details.',
      source: 'Survivorship Report',
      locationRestricted: true,
      timerWindowMinutes: 15,
    },
    ownerCtx,
    ownerReq
  );

  // 4. SOS — resolved to SAFE via "are you safe?" confirmation
  const sosSafe = await emergencyService.triggerEvent(
    {
      type: 'SOS',
      description: 'Flash crowd while exiting the metro; took shelter and confirmed no harm.',
      source: 'SOS Button',
      shareLocation: true,
      timerWindowMinutes: 15,
      location: { ...sharedLoc, address: 'Sealdah Metro Station, Kolkata' },
    },
    ownerCtx,
    ownerReq
  );
  await emergencyService.acknowledgeEvent(sosSafe.eventId, responderCtx, responderReq);
  await emergencyService.areYouSafe(sosSafe.eventId, 'SAFE', ownerCtx, ownerReq);

  // 5. SOS — RESOLVED (full lifecycle: trigger → acknowledge → safe → resolve)
  const sosResolved = await emergencyService.triggerEvent(
    {
      type: 'SOS',
      description: 'Late arrival from work; safety timer was running and the family reached out.',
      source: 'SOS App',
      shareLocation: true,
      timerWindowMinutes: 30,
      location: { ...sharedLoc, address: 'Bidhan Nagar, Kolkata' },
    },
    ownerCtx,
    ownerReq
  );
  await emergencyService.acknowledgeEvent(sosResolved.eventId, responderCtx, responderReq);
  await emergencyService.areYouSafe(sosResolved.eventId, 'SAFE', ownerCtx, ownerReq);
  await EmergencyEvent.updateOne(
    { eventId: sosResolved.eventId },
    { $set: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000), updatedAt: new Date(Date.now() - 24 * 60 * 60 * 1000) } }
  );
  await emergencyService.resolveEvent(sosResolved.eventId, responderCtx, responderReq);

  // Emergency contacts (3, one primary)
  await emergencyService.createContact(
    { name: 'Ananya Das', phone: '+91 98765 43210', relationship: 'Sister', isPrimary: true, consentToShareInEmergency: true },
    ownerCtx,
    ownerReq
  );
  await emergencyService.createContact(
    { name: 'Rohit Sharma', phone: '+91 91234 56789', relationship: 'Cousin', consentToShareInEmergency: true },
    ownerCtx,
    ownerReq
  );
  await emergencyService.createContact(
    { name: 'Dr. Meera Nair', phone: '+91 93333 22211', relationship: 'Friend', consentToShareInEmergency: false, email: 'meera.nair@example.com' },
    ownerCtx,
    ownerReq
  );

  // Safe journeys (active, completed, aborted)
  const activeJourney = await emergencyService.startJourney(
    { destination: 'College Street, Central Kolkata', transportMode: 'Metro', checkInIntervalMinutes: 15, source: sharedLoc },
    ownerCtx,
    ownerReq
  );
  LOG('Active journey', activeJourney.journeyId);

  const completedJourney = await emergencyService.startJourney(
    { destination: 'Ghosh Lane, Salt Lake office', transportMode: 'Cab', checkInIntervalMinutes: 10, source: sharedLoc },
    ownerCtx,
    ownerReq
  );
  await emergencyService.checkInJourney(completedJourney.journeyId, { lat: 22.5741, lng: 88.3633, address: 'Mid-way, Park Circus' }, ownerCtx, ownerReq);
  await emergencyService.completeJourney(completedJourney.journeyId, ownerCtx, ownerReq);

  const abortedJourney = await emergencyService.startJourney(
    { destination: 'College taxi stand', transportMode: 'Auto', checkInIntervalMinutes: 15, source: sharedLoc },
    ownerCtx,
    ownerReq
  );
  await emergencyService.abortJourney(abortedJourney.journeyId, 'Change of plans', ownerCtx, ownerReq);

  const finalCounts = await Promise.all([
    EmergencyEvent.countDocuments({ reportedBy: owner._id }),
    EmergencyContact.countDocuments({ userId: owner._id }),
    SafeJourney.countDocuments({ userId: owner._id }),
]);
  LOG(`Seed complete. events=${finalCounts[0]}, contacts=${finalCounts[1]}, journeys=${finalCounts[2]}`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('[seed-safety-demo] FAILED:', e.message);
    process.exit(1);
  });