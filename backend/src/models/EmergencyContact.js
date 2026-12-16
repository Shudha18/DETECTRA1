const mongoose = require('mongoose');
const { randomUUID: uuidv4 } = require('node:crypto');

const EmergencyContactSchema = new mongoose.Schema(
  {
    contactId: { type: String, default: () => uuidv4(), unique: true, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    relationship: { type: String, trim: true, maxlength: 100 },
    email: { type: String, trim: true, lowercase: true, maxlength: 254 },
    isPrimary: { type: Boolean, default: false },
    isVerified: { type: Boolean, default: false },
    consentToShareInEmergency: { type: Boolean, default: false },
    lastNotifiedAt: { type: Date },
  },
  { timestamps: true }
);

EmergencyContactSchema.index({ userId: 1 });
EmergencyContactSchema.index({ userId: 1, isPrimary: 1 });

module.exports = mongoose.model('EmergencyContact', EmergencyContactSchema);