const mongoose = require('mongoose');

const AuditMetaSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'chain' },
    sequence: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('AuditMeta', AuditMetaSchema);