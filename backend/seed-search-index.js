/**
 * Seed SearchIndex — backfill the real authorization-aware search index for
 * records that were created before indexing hooks existed (seeded cases,
 * documents, evidence, emergency events).
 *
 * This is NOT fake data: it runs the SAME engine the application uses at
 * create/update time (searchService.indexDocument/indexCase/indexEvidence/
 * indexEmergency), so chunking, sensitivity, version and authorization
 * metadata are identical to real-time indexing. Idempotent — safe to re-run.
 *
 * Usage: node seed-search-index.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const logger = require('./src/utils/logger');
const Case = require('./src/models/Case');
const Document = require('./src/models/Document');
const Evidence = require('./src/models/Evidence');
const EmergencyEvent = require('./src/models/EmergencyEvent');
const searchService = require('./src/services/search.service');

async function backfill() {
  await mongoose.connect(process.env.MONGO_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  });

  let indexed = { CASE: 0, DOCUMENT: 0, EVIDENCE: 0, EMERGENCY: 0 };
  let skipped = 0;

  const cases = await Case.find({ 'deleted.isDeleted': { $ne: true } });
  for (const c of cases) {
    const res = await searchService.indexCase(c);
    if (res && res.length) indexed.CASE += res.length;
    else skipped += 1;
  }

  const documents = await Document.find({ isActive: true });
  for (const d of documents) {
    const res = await searchService.indexDocument(d);
    if (res && res.length) indexed.DOCUMENT += res.length;
    else skipped += 1;
  }

  const evidence = await Evidence.find({ isActive: true });
  for (const e of evidence) {
    const res = await searchService.indexEvidence(e);
    if (res && res.length) indexed.EVIDENCE += res.length;
    else skipped += 1;
  }

  const emergencies = await EmergencyEvent.find({});
  for (const em of emergencies) {
    const res = await searchService.indexEmergency(em);
    if (res && res.length) indexed.EMERGENCY += res.length;
    else skipped += 1;
  }

  logger.info(`Search index backfill complete: ${JSON.stringify(indexed)} chunks indexed, ${skipped} records skipped (no searchable text).`);
  await mongoose.disconnect();
}

backfill()
  .then(() => process.exit(0))
  .catch((err) => {
    logger.error(`Search index backfill failed: ${err.message}`);
    process.exit(1);
  });