import api from './api';

const seniorReviewService = {
  list: (params) =>
    api.get('/senior-reviews', { params }),

  getContext: (caseId) =>
    api.get(`/senior-reviews/${caseId}`),

  approve: (caseId, data) =>
    api.post(`/senior-reviews/${caseId}/approve`, data),

  sendBack: (caseId, data) =>
    api.post(`/senior-reviews/${caseId}/send-back`, data),

  reject: (caseId, data) =>
    api.post(`/senior-reviews/${caseId}/reject`, data),
};

export default seniorReviewService;