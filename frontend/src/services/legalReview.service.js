import api from './api';

// CONDITIONAL legal review — never automatic. Requested only by an officer
// with an explicit reason (legalReviewRequired), then decided by a Legal Officer.
const legalReviewService = {
  list: (params) =>
    api.get('/legal-reviews', { params }),

  getContext: (caseId) =>
    api.get(`/legal-reviews/${caseId}`),

  request: (caseId, data) =>
    api.post(`/legal-reviews/${caseId}/request`, data),

  approve: (caseId, data) =>
    api.post(`/legal-reviews/${caseId}/approve`, data),

  sendBack: (caseId, data) =>
    api.post(`/legal-reviews/${caseId}/send-back`, data),

  reject: (caseId, data) =>
    api.post(`/legal-reviews/${caseId}/reject`, data),
};

export default legalReviewService;