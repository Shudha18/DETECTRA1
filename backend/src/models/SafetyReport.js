const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');

const SafetyReportSchema = new mongoose.Schema(
  {
    reportId: { type: String, default: () => uuidv4(), unique: true },
    reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: {
      type: String,
      enum: ['SOS', 'SAFE_JOURNEY', 'INCIDENT', 'EMERGENCY'],
      required: true,
    },
    location: {
      lat: { type: Number },
      lng: { type: Number },
      address: { type: String },
    },
    status: { type: String, default: 'ACTIVE' },
    description: { type: String },
    emergencyContacts: [
      {
        name: { type: String },
        phone: { type: String },
        relationship: { type: String },
      },
    ],
    responders: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        responseTime: { type: Date },
        status: { type: String },
      },
    ],
    evidence: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Evidence' }],
  },
  { timestamps: true }
);

SafetyReportSchema.index({ reportId: 1 });
SafetyReportSchema.index({ reportedBy: 1 });
SafetyReportSchema.index({ type: 1 });
SafetyReportSchema.index({ status: 1 });

module.exports = mongoose.model('SafetyReport', SafetyReportSchema);
