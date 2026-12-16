const mongoose = require('mongoose');

const PermissionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    resource: { type: String, required: true },
    resourceId: { type: String },
    permissionType: {
      type: String,
      enum: ['READ', 'WRITE', 'SHARE', 'APPROVE'],
      required: true,
    },
    grantedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    grantedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

PermissionSchema.index({ userId: 1, resource: 1 });
PermissionSchema.index({ resourceId: 1 });

module.exports = mongoose.model('Permission', PermissionSchema);
