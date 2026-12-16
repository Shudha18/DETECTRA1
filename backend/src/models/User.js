const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { ROLES } = require('../utils/constants');

const UserSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // NOT required. When Firebase Authentication owns the credential the
    // password never leaves Firebase, so there is nothing legitimate to store
    // here and we store nothing. Such a user is created by
    // authService.registerWithFirebaseToken and always carries a firebaseUid.
    // A user without a password can never authenticate through the native
    // email+password path: comparePassword() returns false for them.
    password: { type: String, select: false },
    role: { type: String, enum: Object.values(ROLES), required: true },
    firebaseUid: { type: String, sparse: true },
    phone: { type: String },
    department: { type: String },
    badgeNumber: { type: String },
    isActive: { type: Boolean, default: true },
    mfaEnabled: { type: Boolean, default: false },
    mfaSecret: { type: String, select: false },
    lastLogin: { type: Date },
    permissions: [{ type: String }],
    refreshTokens: [{ type: String, select: false }],
  },
  { timestamps: true }
);

UserSchema.index({ email: 1 });
UserSchema.index({ role: 1 });
UserSchema.index({ firebaseUid: 1 });
UserSchema.index({ isActive: 1 });
UserSchema.index({ createdAt: -1 });

UserSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  // Firebase-owned accounts have no password. Never hash an absent value:
  // bcrypt.hash(undefined) throws and would make the save fail.
  if (!this.password) {
    this.password = undefined;
    return next();
  }
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

UserSchema.methods.comparePassword = async function (candidatePassword) {
  // No stored password means Firebase owns this credential. Refuse rather than
  // throw, so the native login path reports a plain 401 instead of a 500 and
  // no password can ever match.
  if (!this.password) return false;
  return bcrypt.compare(candidatePassword, this.password);
};

UserSchema.methods.toSafeObject = function () {
  const obj = this.toObject();
  delete obj.password;
  delete obj.refreshTokens;
  delete obj.mfaSecret;
  return obj;
};

module.exports = mongoose.model('User', UserSchema);
