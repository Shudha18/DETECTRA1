const User = require('../models/User');
const Case = require('../models/Case');
const Document = require('../models/Document');
const Evidence = require('../models/Evidence');
const WorkflowInstance = require('../models/WorkflowInstance');
const AuditLog = require('../models/AuditLog');
const SecurityAlert = require('../models/SecurityAlert');
const auditService = require('./audit.service');
const { CASE_STATUSES, EVIDENCE_STATUSES, DOCUMENT_STATUSES } = require('../utils/constants');

class AdminDashboardService {
  async getDashboard(user, req) {
    const [users, cases, documents, evidence, workflows, security, audit, safety] =
      await Promise.all([
        this._getUserStats(),
        this._getCaseStats(),
        this._getDocumentStats(),
        this._getEvidenceStats(),
        this._getWorkflowStats(),
        this._getSecurityStats(),
        this._getAuditActivity(),
        this._getSafetyStats(),
      ]);

    return {
      users,
      cases,
      documents,
      evidence,
      workflows,
      security,
      audit,
      safety,
      generatedAt: new Date().toISOString(),
    };
  }

  async _getUserStats() {
    const [total, active, inactive, byRole, recentUsers] = await Promise.all([
      User.countDocuments({}),
      User.countDocuments({ isActive: true }),
      User.countDocuments({ isActive: false }),
      User.aggregate([
        { $group: { _id: '$role', count: { $sum: 1 } } },
        { $project: { role: '$_id', count: 1, _id: 0 } },
        { $sort: { role: 1 } },
      ]),
      User.find({}).sort({ createdAt: -1 }).limit(5).select('name email role isActive createdAt lastLogin'),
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
      recentUsers: recentUsers.map((u) => ({
        _id: u._id,
        name: u.name,
        email: u.email,
        role: u.role,
        isActive: u.isActive,
        createdAt: u.createdAt,
        lastLogin: u.lastLogin,
      })),
    };
  }

  async _getCaseStats() {
    const count = (field) => (value) =>
      Case.countDocuments({ [field]: value }).catch(() => 0);

    const countStatus = count('status');
    const countPriority = count('priority');

    const [total, draft, open, underInvestigation, pendingReview, approved, closed, archived, onHold, rejected, highPriority, critical, recentCases] =
      await Promise.all([
        Case.countDocuments({}),
        countStatus(CASE_STATUSES.DRAFT),
        countStatus(CASE_STATUSES.OPEN),
        countStatus(CASE_STATUSES.UNDER_INVESTIGATION),
        countStatus(CASE_STATUSES.PENDING_REVIEW),
        countStatus(CASE_STATUSES.APPROVED),
        countStatus(CASE_STATUSES.CLOSED),
        countStatus(CASE_STATUSES.ARCHIVED),
        countStatus(CASE_STATUSES.ON_HOLD),
        countStatus(CASE_STATUSES.REJECTED),
        countPriority('HIGH'),
        countPriority('CRITICAL'),
        Case.find({}).sort({ createdAt: -1 }).limit(10)
          .select('caseNumber title status priority sensitivity createdAt updatedAt createdBy')
          .populate('createdBy', 'name email role'),
      ]);

    return {
      total,
      draft,
      open,
      underInvestigation,
      pendingReview,
      approved,
      closed,
      archived,
      onHold,
      rejected,
      highPriority,
      critical,
      recentCases,
    };
  }

  async _getDocumentStats() {
    const count = (field) => (value) =>
      Document.countDocuments({ [field]: value }).catch(() => 0);

    const countStatus = count('status');
    const countAiStatus = count('aiStatus');

    const [total, draft, uploaded, processing, pendingReview, approved, rejected, archived, aiPending, aiProcessing, aiCompleted, aiFailed, recentDocuments] =
      await Promise.all([
        Document.countDocuments({}),
        countStatus('DRAFT'),
        countStatus('UPLOADED'),
        countStatus('PROCESSING'),
        countStatus('PENDING_REVIEW'),
        countStatus('APPROVED'),
        countStatus('REJECTED'),
        countStatus('ARCHIVED'),
        countAiStatus('PENDING'),
        countAiStatus('PROCESSING'),
        countAiStatus('COMPLETED'),
        countAiStatus('FAILED'),
        Document.find({}).sort({ createdAt: -1 }).limit(10)
          .select('documentNumber title documentType status aiStatus sensitivity createdAt mimeType fileSize originalFileName uploadedAt')
          .populate('caseId', 'caseNumber title'),
      ]);

    return {
      total,
      draft,
      uploaded,
      processing,
      pendingReview,
      approved,
      rejected,
      archived,
      aiPending,
      aiProcessing,
      aiCompleted,
      aiFailed,
      recentDocuments,
    };
  }

  async _getEvidenceStats() {
    const count = (field) => (value) =>
      Evidence.countDocuments({ [field]: value }).catch(() => 0);

    const countStatus = count('status');
    const countIntegrity = count('integrityStatus');

    const [total, registered, inCustody, underExamination, transferred, returned, sealed, released, archived, integrityIssues, integrityIntact] =
      await Promise.all([
        Evidence.countDocuments({}),
        countStatus(EVIDENCE_STATUSES.REGISTERED),
        countStatus(EVIDENCE_STATUSES.IN_CUSTODY),
        countStatus(EVIDENCE_STATUSES.UNDER_EXAMINATION),
        countStatus(EVIDENCE_STATUSES.TRANSFERRED),
        countStatus(EVIDENCE_STATUSES.RETURNED),
        countStatus(EVIDENCE_STATUSES.SEALED),
        countStatus(EVIDENCE_STATUSES.RELEASED),
        countStatus(EVIDENCE_STATUSES.ARCHIVED),
        countIntegrity('MISMATCH'),
        countIntegrity('INTACT'),
      ]);

    return {
      total,
      registered,
      inCustody,
      underExamination,
      transferred,
      returned,
      sealed,
      released,
      archived,
      integrityIssues,
      integrityIntact,
    };
  }

  async _getWorkflowStats() {
    const [total, pending, approved, rejected, completed, cancelled] =
      await Promise.all([
        WorkflowInstance.countDocuments({}),
        WorkflowInstance.countDocuments({ status: 'PENDING' }),
        WorkflowInstance.countDocuments({ status: 'APPROVED' }),
        WorkflowInstance.countDocuments({ status: 'REJECTED' }),
        WorkflowInstance.countDocuments({ status: 'COMPLETED' }),
        WorkflowInstance.countDocuments({ status: 'CANCELLED' }),
      ]);

    return { total, pending, approved, rejected, completed, cancelled };
  }

  async _getSecurityStats() {
    const [totalAlerts, openAlerts, acknowledged, resolved, recentAlerts] =
      await Promise.all([
        SecurityAlert.countDocuments({}),
        SecurityAlert.countDocuments({ status: 'OPEN' }),
        SecurityAlert.countDocuments({ status: 'ACKNOWLEDGED' }),
        SecurityAlert.countDocuments({ status: 'RESOLVED' }),
        SecurityAlert.find({}).sort({ createdAt: -1 }).limit(10)
          .select('alertId type severity status createdAt description'),
      ]);

    return {
      totalAlerts,
      openAlerts,
      acknowledged,
      resolved,
      recentAlerts,
    };
  }

  async _getAuditActivity() {
    const [total, recentLogs, integrity] =
      await Promise.all([
        AuditLog.countDocuments({}),
        AuditLog.find({}).sort({ timestamp: -1 }).limit(15)
          .select('action eventType severity result timestamp performedBy targetType targetId details')
          .populate('performedBy', 'name email role'),
        auditService.verifyIntegrity({ checkAll: true }),
      ]);

    return {
      total,
      recentLogs,
      integrity,
    };
  }

  async _getSafetyStats() {
    try {
      const EmergencyEventModel = require('../models/EmergencyEvent');
      const [activeEmergencies, totalEmergencies, resolved, recentEvents] =
        await Promise.all([
          EmergencyEventModel.countDocuments({ status: { $in: ['TRIGGERED', 'ACKNOWLEDGED', 'IN_PROGRESS'] } }),
          EmergencyEventModel.countDocuments({}),
          EmergencyEventModel.countDocuments({ status: 'RESOLVED' }),
          EmergencyEventModel.find({}).sort({ createdAt: -1 }).limit(10)
            .select('eventId type status priority createdAt description'),
        ]);

      return {
        activeEmergencies,
        totalEmergencies,
        resolved,
        recentEvents,
      };
    } catch {
      return {
        activeEmergencies: 0,
        totalEmergencies: 0,
        resolved: 0,
        recentEvents: [],
      };
    }
  }
}

module.exports = new AdminDashboardService();
