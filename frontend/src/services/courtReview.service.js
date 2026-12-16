import api from './api';

// CONDITIONAL court-side review / controlled court-side access — never
// automatic. Engaged only by an explicit, audited request
// (courtReviewRequired + meaningful reason) from an authorized officer, then
// assigned to a COURT_USER. COURT_USER is a controlled read/review role: the
// court side records a response and completes the round; it never closes or
// archives the case and never approves the investigation itself.
const courtReviewService = {
  list: (params) =>
    api.get('/court-reviews', { params }),

  getContext: (caseId) =>
    api.get(`/court-reviews/${caseId}`),

  request: (caseId, data) =>
    api.post(`/court-reviews/${caseId}/request`, data),

  assign: (caseId, data) =>
    api.post(`/court-reviews/${caseId}/assign`, data),

  respond: (caseId, data) =>
    api.post(`/court-reviews/${caseId}/respond`, data),

  complete: (caseId) =>
    api.post(`/court-reviews/${caseId}/complete`),
};

export default courtReviewService;