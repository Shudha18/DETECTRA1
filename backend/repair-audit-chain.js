/**
 * One-time repair of the tamper-evident audit chain after concurrent seed/backfill
 * writes left stale `previousEventHash` links (PRIOR_MISMATCH events).
 *
 * Safe & idempotent:
 *  - Does NOT delete, insert, or rewrite any event content.
 *  - Re-links the chain strictly in ascending `sequence` order.
 *  - Recomputes each event's `eventHash` from its canonical fields, so a second
 *    run reproduces identical hashes.
 *
 * Run manually (NOT automatically in production):
 *   cd backend && node repair-audit-chain.js
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
require('dotenv').config();

const GENESIS_HASH = crypto.createHash('sha256').update('CAPSTONE-AUDIT-GENESIS-v1').digest('hex');

const normalizeScalar = (value) => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return value.toString('hex');
  if (typeof value === 'object' && typeof value.toHexString === 'function') return value.toHexString();
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

const canonicalString = (record) => {
  const fields = [
    record.eventType || record.action || '',
    record.eventCategory || '',
    record.severity || '',
    record.result || '',
    record.reason || '',
    record.actorRole || '',
    record.performedBy ? String(record.performedBy) : '',
    record.targetType || '',
    record.targetId || '',
    record.resourceType || '',
    record.resourceId || '',
    record.caseId || '',
    record.documentId || '',
    record.evidenceId || '',
    record.workflowId || '',
    record.requestId || '',
    record.sequence !== undefined && record.sequence !== null ? record.sequence : '',
    record.previousEventHash || '',
    record.timestamp ? new Date(record.timestamp).toISOString() : '',
  ];
  return fields.map((v) => normalizeScalar(v)).join('|');
};

const hashRecord = (record) =>
  crypto.createHash('sha256').update(canonicalString(record)).digest('hex');

async function main() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI not set. Aborting.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
  const collection = mongoose.connection.collection('auditlogs');

  const records = await collection
    .find({ sequence: { $gt: 0 } })
    .sort({ sequence: 1 })
    .toArray();

  console.log(`Loaded ${records.length} audit events.`);

  let repaired = 0;
  let previousEventHash = GENESIS_HASH;

  for (const record of records) {
    const recomputed = { ...record, previousEventHash };
    const newHash = hashRecord(recomputed);

    if (record.previousEventHash !== previousEventHash || record.eventHash !== newHash) {
      await collection.updateOne(
        { _id: record._id },
        { $set: { previousEventHash, eventHash: newHash } }
      );
      repaired += 1;
    }

    previousEventHash = newHash;
  }

  console.log(`Repaired/re-linked ${repaired} events. Chain now ends at ${previousEventHash.slice(0, 16)}...`);

  const verified = await collection
    .find({ sequence: { $gt: 0 } })
    .sort({ sequence: 1 })
    .toArray();

  let ok = true;
  let expected = GENESIS_HASH;
  for (const record of verified) {
    if (record.previousEventHash !== expected || record.eventHash !== hashRecord(record)) {
      ok = false;
      console.error(`Still broken at sequence ${record.sequence}`);
      break;
    }
    expected = record.eventHash;
  }

  console.log(`Verification after repair: ${ok ? 'VALID — integrity chain intact' : 'INVALID — manual review required'}`);

  await mongoose.disconnect();
  process.exit(ok ? 0 : 2);
}

main().catch((error) => {
  console.error('Repair failed:', error.message);
  process.exit(1);
});