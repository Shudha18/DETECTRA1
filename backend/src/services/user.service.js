const crypto = require('crypto');
const User = require('../models/User');
const auditService = require('./audit.service');
const { ROLE_PERMISSIONS, ROLES, PERMISSIONS, AUDIT_EVENTS } = require('../utils/constants');
const logger = require('../utils/logger');

const PROFILE_FIELDS = ['name', 'phone', 'department', 'badgeNumber', 'email'];
const DISALLOWED_FIELDS = ['password', 'refreshTokens', 'mfaSecret', 'firebaseUid'];

const ALL_PERMISSIONS = Object.values(PERMISSIONS);

const validPermissionList = (permissions) => {
  if (!Array.isArray(permissions)) return false;
  return permissions.every((p) => ALL_PERMISSIONS.includes(p));
};

class UserService {
  async getUsers(filters = {}, pagination = {}) {
    const { page = 1, limit = 20 } = pagination;
    const skip = (page - 1) * limit;

    const query = {};
    if (filters.role) query.role = filters.role;
    if (filters.isActive !== undefined) query.isActive = filters.isActive;
    if (filters.search) {
      query.$or = [
        { name: { $regex: filters.search, $options: 'i' } },
        { email: { $regex: filters.search, $options: 'i' } },
        { badgeNumber: { $regex: filters.search, $options: 'i' } },
        { department: { $regex: filters.search, $options: 'i' } },
      ];
    }

    const [users, total] = await Promise.all([
      User.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
      User.countDocuments(query),
    ]);

    return {
      users: users.map((u) => u.toSafeObject()),
      pagination: {
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        total,
        pages: Math.ceil(total / limit),
      },
    };
  }

  async getUserById(userId) {
    const user = await User.findById(userId);
    if (!user) {
      throw Object.assign(new Error('User not found'), { statusCode: 404 });
    }
    return user.toSafeObject();
  }

  async createUser(userData, requestor, req) {
    if (!requestor || requestor.role !== ROLES.SUPER_ADMIN) {
      throw Object.assign(new Error('Only Super Admin can create users'), { statusCode: 403 });
    }

    const { name, email, phone, department, badgeNumber } = userData;
    if (!name || !email) {
      throw Object.assign(new Error('Name and email are required'), { statusCode: 400 });
    }

    const normalizedEmail = email.toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      throw Object.assign(new Error('Email already registered'), { statusCode: 409 });
    }

    const requestedRole = userData.role || ROLES.INVESTIGATION_OFFICER;
    const role = Object.values(ROLES).includes(requestedRole)
      ? requestedRole
      : ROLES.INVESTIGATION_OFFICER;
    const password = userData.password || crypto.randomBytes(12).toString('hex');

    let firebaseUid = null;

    // Create in Firebase Auth if configured
    const { getFirebaseApp } = require('../config/firebase');
    if (getFirebaseApp()) {
      try {
        const { getAuth } = require('firebase-admin/auth');
        const firebaseUser = await getAuth().createUser({
          email: normalizedEmail,
          password,
          displayName: name.trim(),
          disabled: false,
        });
        firebaseUid = firebaseUser.uid;
        logger.info(`Firebase user created: ${normalizedEmail} (${firebaseUid})`);
      } catch (fbError) {
        // If user already exists in Firebase, fetch the UID
        if (fbError.code === 'auth/email-already-exists') {
          try {
            const existing = await getAuth().getUserByEmail(normalizedEmail);
            firebaseUid = existing.uid;
            // Update password in Firebase
            await getAuth().updateUser(firebaseUid, { password });
            logger.info(`Firebase user already existed, updated password: ${normalizedEmail}`);
          } catch (e2) {
            logger.warn(`Could not resolve existing Firebase user: ${e2.message}`);
          }
        } else {
          logger.warn(`Firebase user creation failed (proceeding with MongoDB only): ${fbError.message}`);
        }
      }
    }

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      firebaseUid,
      role,
      phone,
      department,
      badgeNumber,
      permissions: ROLE_PERMISSIONS[role] || [],
      isActive: true,
    });

    await auditService.log(
      AUDIT_EVENTS.USER_CREATED,
      requestor.id,
      'User',
      user._id,
      { email: user.email, role: user.role },
      req
    );

    logger.info(`User created: ${user.email} (${user.role}) by ${requestor.id}`);
    return user.toSafeObject();
  }

  async updateUser(userId, updateData, requestor, req) {
    const user = await User.findById(userId);
    if (!user) {
      throw Object.assign(new Error('User not found'), { statusCode: 404 });
    }

    const changes = {};

    for (const field of DISALLOWED_FIELDS) {
      delete updateData[field];
    }

    if (Object.prototype.hasOwnProperty.call(updateData, 'role')) {
      if (requestor.role !== ROLES.SUPER_ADMIN) {
        throw Object.assign(new Error('Only Super Admin can change roles'), { statusCode: 403 });
      }
      const nextRole = updateData.role;
      if (!Object.values(ROLES).includes(nextRole)) {
        throw Object.assign(new Error('Invalid role'), { statusCode: 400 });
      }
      if (user._id.toString() === requestor.id.toString()) {
        throw Object.assign(new Error('You cannot change your own role'), { statusCode: 403 });
      }
      await this._assertLastAdminNotDepromoted(user, nextRole);
      changes.role = nextRole;
      changes.permissions = ROLE_PERMISSIONS[nextRole] || [];
      const didChangeRole = user.role !== nextRole;
      user.role = nextRole;
      user.permissions = changes.permissions;
      if (didChangeRole) {
        await auditService.log(
          AUDIT_EVENTS.ROLE_CHANGED,
          requestor.id,
          'User',
          user._id,
          { email: user.email, from: user.role, to: nextRole },
          req
        );
      }
    }

    for (const field of PROFILE_FIELDS) {
      if (updateData[field] && updateData[field] !== user[field]) {
        changes[field] = updateData[field];
        user[field] = updateData[field];
      }
    }

    if (Object.prototype.hasOwnProperty.call(updateData, 'isActive') ||
        Object.prototype.hasOwnProperty.call(updateData, 'permissions')) {
      throw Object.assign(new Error('Use the dedicated endpoints to change status or permissions'), { statusCode: 400 });
    }

    if (Object.keys(changes).length > 0) {
      await user.save({ validateBeforeSave: true });
      await auditService.log(
        AUDIT_EVENTS.USER_UPDATED,
        requestor.id,
        'User',
        user._id,
        { email: user.email, changes: Object.keys(changes) },
        req
      );
    }

    return user.toSafeObject();
  }

  async changeRole(userId, newRole, requestor, req) {
    if (!requestor || requestor.role !== ROLES.SUPER_ADMIN) {
      throw Object.assign(new Error('Only Super Admin can change roles'), { statusCode: 403 });
    }

    if (!Object.values(ROLES).includes(newRole)) {
      throw Object.assign(new Error('Invalid role'), { statusCode: 400 });
    }

    const user = await User.findById(userId);
    if (!user) {
      throw Object.assign(new Error('User not found'), { statusCode: 404 });
    }

    if (user._id.toString() === requestor.id.toString()) {
      throw Object.assign(new Error('You cannot change your own role'), { statusCode: 403 });
    }

    await this._assertLastAdminNotDepromoted(user, newRole);

    const fromRole = user.role;
    if (fromRole === newRole) {
      return user.toSafeObject();
    }

    user.role = newRole;
    user.permissions = ROLE_PERMISSIONS[newRole] || [];
    await user.save({ validateBeforeSave: false });

    await auditService.log(
      AUDIT_EVENTS.ROLE_CHANGED,
      requestor.id,
      'User',
      user._id,
      { email: user.email, from: fromRole, to: newRole },
      req
    );

    logger.info(`Role changed: ${user.email} ${fromRole} -> ${newRole} by ${requestor.id}`);
    return user.toSafeObject();
  }

  async setUserStatus(userId, isActive, requestor, req) {
    const user = await User.findById(userId);
    if (!user) {
      throw Object.assign(new Error('User not found'), { statusCode: 404 });
    }

    if (user._id.toString() === requestor.id.toString()) {
      throw Object.assign(new Error('You cannot change your own account status'), { statusCode: 403 });
    }

    if (!isActive) {
      if (user.role === ROLES.SUPER_ADMIN) {
        const adminCount = await User.countDocuments({ role: ROLES.SUPER_ADMIN, isActive: true });
        if (adminCount <= 1) {
          throw Object.assign(new Error('Cannot deactivate the last Super Admin'), { statusCode: 400 });
        }
      }
    }

    if (user.isActive === isActive) {
      return user.toSafeObject();
    }

    user.isActive = isActive;
    if (!isActive) {
      user.refreshTokens = [];
    }
    await user.save({ validateBeforeSave: false });

    await auditService.log(
      isActive ? AUDIT_EVENTS.USER_ACTIVATED : AUDIT_EVENTS.USER_DEACTIVATED,
      requestor.id,
      'User',
      user._id,
      { email: user.email, isActive },
      req
    );

    logger.info(`User ${isActive ? 'activated' : 'deactivated'}: ${user.email} by ${requestor.id}`);
    return user.toSafeObject();
  }

  async updatePermissions(userId, permissions, requestor, req) {
    if (!requestor || requestor.role !== ROLES.SUPER_ADMIN) {
      throw Object.assign(new Error('Only Super Admin can manage permissions'), { statusCode: 403 });
    }

    if (!validPermissionList(permissions)) {
      throw Object.assign(new Error('Invalid permissions list'), { statusCode: 400 });
    }

    const user = await User.findById(userId);
    if (!user) {
      throw Object.assign(new Error('User not found'), { statusCode: 404 });
    }

    if (user._id.toString() === requestor.id.toString()) {
      throw Object.assign(new Error('You cannot modify your own permissions'), { statusCode: 403 });
    }

    const unique = [...new Set(permissions)];
    user.permissions = unique;
    await user.save({ validateBeforeSave: false });

    await auditService.log(
      AUDIT_EVENTS.PERMISSION_CHANGED,
      requestor.id,
      'User',
      user._id,
      { email: user.email, permissions: unique },
      req
    );

    return user.toSafeObject();
  }

  async deleteUser(userId, requestor, req) {
    const user = await User.findById(userId);
    if (!user) {
      throw Object.assign(new Error('User not found'), { statusCode: 404 });
    }

    if (user._id.toString() === requestor.id.toString()) {
      throw Object.assign(new Error('You cannot delete your own account'), { statusCode: 403 });
    }

    if (user.role === ROLES.SUPER_ADMIN) {
      const adminCount = await User.countDocuments({ role: ROLES.SUPER_ADMIN, isActive: true });
      if (adminCount <= 1) {
        throw Object.assign(new Error('Cannot deactivate the last Super Admin'), { statusCode: 400 });
      }
    }

    user.isActive = false;
    user.refreshTokens = [];
    await user.save({ validateBeforeSave: false });

    await auditService.log(
      AUDIT_EVENTS.USER_DEACTIVATED,
      requestor.id,
      'User',
      user._id,
      { email: user.email, method: 'DELETE' },
      req
    );

    logger.info(`User deactivated: ${user.email} by ${requestor.id}`);
    return true;
  }

  async getUsersByRole(role, pagination = {}) {
    const { page = 1, limit = 20 } = pagination;
    const skip = (page - 1) * limit;

    const [users, total] = await Promise.all([
      User.find({ role, isActive: true }).sort({ createdAt: -1 }).skip(skip).limit(limit),
      User.countDocuments({ role, isActive: true }),
    ]);

    return {
      users: users.map((u) => u.toSafeObject()),
      pagination: {
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        total,
        pages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Lightweight assignment directory for case/review/forensic assignment
   * UIs. Returns ACTIVE users belonging to assignable functional roles ONLY,
   * with a minimal projection — never credentials, tokens, permissions or
   * profile data. Gated server-side by requireAnyPermission on the route, so
   * SUPER_ADMIN / SENIOR_OFFICER / SUPER_OFFICER / INVESTIGATION_OFFICER /
   * LEGAL_OFFICER can populate assignment dropdowns without needing the
   * SUPER_ADMIN-only users.view permission.
   */
  async getAssignableUsers() {
    const assignableRoles = [
      ROLES.INVESTIGATION_OFFICER,
      ROLES.SENIOR_OFFICER,
      ROLES.SUPER_OFFICER,
      ROLES.FORENSIC_OFFICER,
      ROLES.LEGAL_OFFICER,
      ROLES.COURT_USER,
    ];
    const users = await User.find({ role: { $in: assignableRoles }, isActive: true }).sort({ name: 1 });
    return users.map((u) => ({
      _id: u._id,
      name: u.name,
      email: u.email,
      role: u.role,
      department: u.department,
    }));
  }

  async getUserByFirebaseUid(firebaseUid) {
    return User.findOne({ firebaseUid });
  }

  async getRoles() {
    return Object.keys(ROLES).map((role) => ({
      value: role,
      label: role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    }));
  }

  async getPermissionMatrix() {
    return {
      roles: Object.keys(ROLES),
      permissions: ALL_PERMISSIONS,
      rolePermissions: ROLE_PERMISSIONS,
    };
  }

  async getStats() {
    const [total, active, inactive, byRole, recentUsers, recentAudit] = await Promise.all([
      User.countDocuments({}),
      User.countDocuments({ isActive: true }),
      User.countDocuments({ isActive: false }),
      User.aggregate([
        { $group: { _id: '$role', count: { $sum: 1 } } },
        { $project: { role: '$_id', count: 1, _id: 0 } },
        { $sort: { role: 1 } },
      ]),
      User.find({}).sort({ createdAt: -1 }).limit(5),
      auditService.getLogs({}, { page: 1, limit: 10 }),
    ]);

    const byRoleMap = {};
    byRole.forEach((entry) => {
      byRoleMap[entry.role] = entry.count;
    });

    return {
      total,
      active,
      inactive,
      byRole: byRoleMap,
      recentUsers: recentUsers.map((u) => u.toSafeObject()),
      recentAudit: recentAudit.logs,
    };
  }

  async _assertLastAdminNotDepromoted(user, nextRole) {
    if (user.role === ROLES.SUPER_ADMIN && user.isActive && nextRole !== ROLES.SUPER_ADMIN) {
      const adminCount = await User.countDocuments({ role: ROLES.SUPER_ADMIN, isActive: true });
      if (adminCount <= 1) {
        throw Object.assign(new Error('Cannot remove the last active Super Admin'), { statusCode: 400 });
      }
    }
  }
}

module.exports = new UserService();