import api from './api';

// CONDITIONAL super officer (higher-command) review — never automatic.
// Requested only by an authorized officer with an explicit reason
// (superOfficerReviewRequired), then decided by a Super Officer.
const superReviewService = {
  list: (params) =>
    api.get('/super-reviews', { params }),

  getContext: (caseId) =>
    api.get(`/super-reviews/${caseId}`),

  request: (caseId, data) =>
    api.post(`/super-reviews/${caseId}/request`, data),

  approve: (caseId, data) =>
    api.post(`/super-reviews/${caseId}/approve`, data),

  sendBack: (caseId, data) =>
    api.post(`/super-reviews/${caseId}/send-back`, data),

  reject: (caseId, data) =>
    api.post(`/super-reviews/${caseId}/reject`, data),
};

export default superReviewService;