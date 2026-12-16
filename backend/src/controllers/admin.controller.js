const adminService = require('../services/admin.service');
const { sendSuccess } = require('../utils/response');

exports.getDashboard = async (req, res, next) => {
  try {
    const data = await adminService.getDashboard(req.user, req);
    return sendSuccess(res, data, 'Admin dashboard retrieved successfully');
  } catch (error) {
    next(error);
  }
};
