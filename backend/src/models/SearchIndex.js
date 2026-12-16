const mongoose = require('mongoose');

const SearchIndexSchema = new mongoose.Schema({
  chunkId: { type: String, required: true, unique: true },
  sourceType: { type: String, required: true, enum: ['DOCUMENT', 'EVIDENCE', 'CASE', 'EMERGENCY'] },
  sourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
  caseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', index: true },
  title: { type: String, required: true },
  text: { type: String, required: true },
  embedding: { type: [Number], default: [] },
  sensitivity: { type: String, enum: ['NORMAL', 'CONFIDENTIAL', 'SENSITIVE', 'HIGHLY_CLASSIFIED'], default: 'NORMAL', index: true },
  status: { type: String, enum: ['ACTIVE', 'INACTIVE', 'ARCHIVED'], default: 'ACTIVE', index: true },
  version: { type: Number, default: 1 },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  indexedAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
}, { timestamps: true });

SearchIndexSchema.index({ caseId: 1, sourceType: 1 });
SearchIndexSchema.index({ sourceType: 1, sourceId: 1 });
SearchIndexSchema.index({ status: 1, sensitivity: 1 });
SearchIndexSchema.index({ title: 'text', text: 'text' });

module.exports = mongoose.model('SearchIndex', SearchIndexSchema);
