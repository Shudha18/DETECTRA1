const BreakGlassRequest = require('../models/BreakGlassRequest');
const auditService = require('./audit.service');
const { SECURITY_EVENTS, SEVERITY } = require('../utils/constants');

/**
 * Break-glass FOUNDATION ONLY.
 *
 * These records are fully audited but grant NO additional permissions. The
 * emergency-verification / elevated-access enforcement that would consume an
 * approved grant is intentionally left as documented future work so that this
 * foundation can never be misused as a silent privilege-backdoor.
 */
class BreakGlassService {
  async requestBreakGlass(user, data, req) {
    const request = await BreakGlassRequest.create({
      requestedBy: user.id,
      reason: data.reason,
      scope: data.scope,
    });

    await auditService.log(
      SECURITY_EVENTS.BREAK_GLASS_REQUESTED,
      user.id,
      'BreakGlassRequest',
      request.requestId,
      { requestId: request.requestId, scope: data.scope, reason: data.reason },
      req,
      { severity: SEVERITY.MEDIUM }
    );

    return request;
  }

  async listRequests(filters = {}, pagination = {}) {
    const { page = 1, limit = 50 } = pagination;
    const query = {};
    if (filters.status) query.status = filters.status;
    if (filters.actorId) query.requestedBy = filters.actorId;

    const [requests, total] = await Promise.all([
      BreakGlassRequest.find(query)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('requestedBy', 'name email role')
        .populate('approvedBy', 'name email role'),
      BreakGlassRequest.countDocuments(query),
    ]);

    return {
      requests,
      pagination: {
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        total,
        pages: Math.ceil(total / limit),
      },
    };
  }

  async decide(requestId, approver, decision, durationMinutes, notes, req) {
    const request = await BreakGlassRequest.findOne({ requestId });
    if (!request) {
      throw Object.assign(new Error('Break-glass request not found'), { statusCode: 404 });
    }
    if (request.status !== 'REQUESTED') {
      throw Object.assign(new Error('Break-glass request is already decided'), { statusCode: 400 });
    }
    if (approver.role !== 'SUPER_ADMIN') {
      throw Object.assign(new Error('Only SUPER_ADMIN can approve break-glass requests'), { statusCode: 403 });
    }

    if (decision === 'APPROVE') {
      request.status = 'GRANTED';
      request.approvedBy = approver.id;
      request.approvedAt = new Date();
      request.expiresAt = new Date(Date.now() + (durationMinutes || 30) * 60 * 1000);
      request.notes = notes || 'Approved. Does NOT grant elevated access in this build.';
      await request.save();

      await auditService.log(
        SECURITY_EVENTS.BREAK_GLASS_GRANTED,
        approver.id,
        'BreakGlassRequest',
        request.requestId,
        { requestId: request.requestId, scope: request.scope, expiresAt: request.expiresAt },
        req,
        { severity: SEVERITY.HIGH }
      );
    } else {
      request.status = 'DENIED';
      request.notes = notes || 'Denied';
      await request.save();

      await auditService.log(
        SECURITY_EVENTS.BREAK_GLASS_DENIED,
        approver.id,
        'BreakGlassRequest',
        request.requestId,
        { requestId: request.requestId, scope: request.scope, reason: notes || 'denied' },
        req,
        { severity: SEVERITY.MEDIUM, result: 'FAILURE' }
      );
    }

    return request;
  }

  async revoke(requestId, approver, req) {
    const request = await BreakGlassRequest.findOne({ requestId });
    if (!request) {
      throw Object.assign(new Error('Break-glass request not found'), { statusCode: 404 });
    }
    if (request.status !== 'GRANTED') {
      throw Object.assign(new Error('Only granted requests can be revoked'), { statusCode: 400 });
    }

    request.status = 'REVOKED';
    request.revokedBy = approver.id;
    request.revokedAt = new Date();
    await request.save();

    await auditService.log(
      SECURITY_EVENTS.BREAK_GLASS_REVOKED,
      approver.id,
      'BreakGlassRequest',
      request.requestId,
      { requestId: request.requestId, scope: request.scope },
      req,
      { severity: SEVERITY.HIGH }
    );

    return request;
  }
}

module.exports = new BreakGlassService();