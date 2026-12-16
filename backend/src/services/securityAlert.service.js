const SecurityAlert = require('../models/SecurityAlert');
const auditService = require('./audit.service');
const { SECURITY_EVENTS } = require('../utils/constants');

const ALERT_STATUS = {
  OPEN: 'OPEN',
  ACKNOWLEDGED: 'ACKNOWLEDGED',
  INVESTIGATING: 'INVESTIGATING',
  RESOLVED: 'RESOLVED',
  FALSE_POSITIVE: 'FALSE_POSITIVE',
};

class SecurityAlertService {
  async getAlerts(filters = {}, pagination = {}) {
    const { page = 1, limit = 50 } = pagination;
    const skip = (page - 1) * limit;

    const query = {};
    if (filters.status) query.status = filters.status;
    if (filters.severity) query.severity = filters.severity;
    if (filters.type) query.type = filters.type;
    if (filters.actorId) query.actorId = filters.actorId;
    if (filters.from || filters.to) {
      query.createdAt = {};
      if (filters.from) query.createdAt.$gte = new Date(filters.from);
      if (filters.to) query.createdAt.$lte = new Date(filters.to);
    }

    const [alerts, total] = await Promise.all([
      SecurityAlert.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('actorId', 'name email'),
      SecurityAlert.countDocuments(query),
    ]);

    return {
      alerts,
      pagination: {
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        total,
        pages: Math.ceil(total / limit),
      },
    };
  }

  async acknowledge(alertId, user, req) {
    const alert = await SecurityAlert.findById(alertId);
    if (!alert) {
      throw Object.assign(new Error('Alert not found'), { statusCode: 404 });
    }

    if ([ALERT_STATUS.RESOLVED, ALERT_STATUS.FALSE_POSITIVE].includes(alert.status)) {
      throw Object.assign(new Error('Resolved or false-positive alerts cannot be acknowledged'), { statusCode: 400 });
    }

    alert.status = ALERT_STATUS.ACKNOWLEDGED;
    alert.acknowledgedAt = new Date();
    alert.acknowledgedBy = user.id;
    await alert.save();

    await auditService.log(
      SECURITY_EVENTS.SECURITY_ALERT_ACKNOWLEDGED,
      user.id,
      'SecurityAlert',
      alert.alertId,
      { alertId: alert.alertId, type: alert.type, severity: alert.severity },
      req
    );

    return alert;
  }

  async resolve(alertId, user, resolution, req) {
    const alert = await SecurityAlert.findById(alertId);
    if (!alert) {
      throw Object.assign(new Error('Alert not found'), { statusCode: 404 });
    }

    if ([ALERT_STATUS.RESOLVED, ALERT_STATUS.FALSE_POSITIVE].includes(alert.status)) {
      throw Object.assign(new Error('Alert is already resolved'), { statusCode: 400 });
    }

    alert.status = /false[_ -]?positive/i.test(resolution || '') ? ALERT_STATUS.FALSE_POSITIVE : ALERT_STATUS.RESOLVED;
    alert.resolution = resolution || null;
    alert.resolvedAt = new Date();
    alert.resolvedBy = user.id;
    await alert.save();

    await auditService.log(
      SECURITY_EVENTS.SECURITY_ALERT_RESOLVED,
      user.id,
      'SecurityAlert',
      alert.alertId,
      { alertId: alert.alertId, type: alert.type, resolution: alert.resolution },
      req
    );

    return alert;
  }
}

module.exports = new SecurityAlertService();
module.exports.ALERT_STATUS = ALERT_STATUS;