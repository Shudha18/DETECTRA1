const mongoose = require('mongoose');

const CaseCounterSchema = new mongoose.Schema(
  {
    year: { type: Number, required: true, unique: true },
    seq: { type: Number, default: 0 },
  },
  { timestamps: true }
);

CaseCounterSchema.index({ year: 1 });

module.exports = mongoose.model('CaseCounter', CaseCounterSchema);