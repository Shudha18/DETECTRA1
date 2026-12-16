/**
 * Chain of Custody — tamper-evident, append-only custody ledger.
 *
 * Every custody event references the previous event via `previousEventHash`
 * and stores its own `eventHash` computed from a canonical serialization of the
 * event (including the previous hash). Recomputing the chain detects any
 * modification to a stored event. This is a hash-linked chain, NOT a
 * blockchain.
 *
 * Append-only is enforced at the service/API layer (no update/delete routes)
 * and hardened here by marking every custody field immutable so Mongoose
 * silently drops attempts to mutate an existing record.
 */
const mongoose = require('mongoose');
const { CUSTODY_EVENT_TYPES } = require('../utils/constants');

const ChainOfCustodySchema = new mongoose.Schema(
  {
    evidenceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Evidence', required: true, immutable: true },
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', required: true, immutable: true },
    eventType: { type: String, enum: Object.values(CUSTODY_EVENT_TYPES), required: true, immutable: true },
    fromCustodian: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
    fromCustodianRole: { type: String, default: null, immutable: true },
    toCustodian: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
    toCustodianRole: { type: String, default: null, immutable: true },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    performedByRole: { type: String, required: true, immutable: true },
    timestamp: { type: Date, default: Date.now, immutable: true },
    reason: { type: String, trim: true, default: null, immutable: true },
    notes: { type: String, trim: true, default: null, immutable: true },
    location: { type: String, trim: true, default: null, immutable: true },
    integrityHash: { type: String, default: null, immutable: true },
    previousEventHash: { type: String, default: null, immutable: true },
    eventHash: { type: String, required: true, unique: true, index: true, immutable: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  },
  { timestamps: true }
);

ChainOfCustodySchema.index({ evidenceId: 1, timestamp: 1 });
ChainOfCustodySchema.index({ evidenceId: 1, createdAt: 1 });
ChainOfCustodySchema.index({ eventType: 1 });

module.exports = mongoose.model('ChainOfCustody', ChainOfCustodySchema);