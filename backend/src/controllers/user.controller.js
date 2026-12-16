const userService = require('../services/user.service');
const { sendSuccess, sendError } = require('../utils/response');
const logger = require('../utils/logger');

exports.getUsers = async (req, res, next) => {
  try {
    const { role, isActive, search, page, limit } = req.query;
    const result = await userService.getUsers(
      { role, isActive: isActive !== undefined ? isActive === 'true' : undefined, search },
      { page, limit }
    );
    return sendSuccess(res, result, 'Users retrieved');
  } catch (error) {
    logger.error(`Get users error: ${error.message}`);
    next(error);
  }
};

exports.getUserById = async (req, res, next) => {
  try {
    const user = await userService.getUserById(req.params.id);
    return sendSuccess(res, user, 'User retrieved');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    next(error);
  }
};

exports.createUser = async (req, res, next) => {
  try {
    const user = await userService.createUser(req.body, req.user, req);
    return sendSuccess(res, user, 'User created', 201);
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    next(error);
  }
};

exports.updateUser = async (req, res, next) => {
  try {
    const user = await userService.updateUser(req.params.id, req.body, req.user, req);
    return sendSuccess(res, user, 'User updated');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    next(error);
  }
};

exports.changeRole = async (req, res, next) => {
  try {
    const user = await userService.changeRole(req.params.id, req.body.role, req.user, req);
    return sendSuccess(res, user, 'Role updated');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    next(error);
  }
};

exports.setUserStatus = async (req, res, next) => {
  try {
    const user = await userService.setUserStatus(req.params.id, req.body.isActive, req.user, req);
    return sendSuccess(res, user, 'User status updated');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    next(error);
  }
};

exports.updatePermissions = async (req, res, next) => {
  try {
    const user = await userService.updatePermissions(req.params.id, req.body.permissions, req.user, req);
    return sendSuccess(res, user, 'Permissions updated');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    next(error);
  }
};

exports.deleteUser = async (req, res, next) => {
  try {
    await userService.deleteUser(req.params.id, req.user, req);
    return sendSuccess(res, null, 'User deactivated');
  } catch (error) {
    if (error.statusCode) {
      return sendError(res, error.message, error.statusCode);
    }
    next(error);
  }
};

exports.getUsersByRole = async (req, res, next) => {
  try {
    const { page, limit } = req.query;
    const result = await userService.getUsersByRole(req.params.role, { page, limit });
    return sendSuccess(res, result, 'Users retrieved by role');
  } catch (error) {
    next(error);
  }
};

exports.getAssignableUsers = async (req, res, next) => {
  try {
    const users = await userService.getAssignableUsers();
    return sendSuccess(res, { users }, 'Assignable users retrieved');
  } catch (error) {
    next(error);
  }
};

exports.getRoles = async (req, res, next) => {
  try {
    const roles = await userService.getRoles();
    return sendSuccess(res, { roles }, 'Roles retrieved');
  } catch (error) {
    next(error);
  }
};

exports.getPermissionMatrix = async (req, res, next) => {
  try {
    const matrix = await userService.getPermissionMatrix();
    return sendSuccess(res, matrix, 'Permission matrix retrieved');
  } catch (error) {
    next(error);
  }
};

exports.getStats = async (req, res, next) => {
  try {
    const stats = await userService.getStats();
    return sendSuccess(res, stats, 'User statistics retrieved');
  } catch (error) {
    next(error);
  }
};