import api from './api';

const escalationService = {
  createEscalation: (data) => api.post('/safety-escalations', data),
  listEscalations: (params) => api.get('/safety-escalations', { params }),
  getEscalation: (id) => api.get(`/safety-escalations/${id}`),
  resolveEscalation: (id, note = '') => api.post(`/safety-escalations/${id}/resolve`, { note }),
  cancelEscalation: (id, note = '') => api.post(`/safety-escalations/${id}/cancel`, { note }),

  // Opening an investigation from an escalation. Only the four case fields are
  // sent: a woman's name, number, email or position are deliberately not part
  // of this call, because the safety record is referenced by the case rather
  // than copied into it.
  createCaseFromEscalation: (id, data = {}) =>
    api.post(`/safety-escalations/${id}/create-case`, {
      title: data.title,
      description: data.description,
      type: data.type,
      priority: data.priority,
    }),

  // Asks the Legal Officer to assess the linked case. This records a request
  // and nothing else — no conclusion, no new case.
  requestLegalReview: (id, reason) => api.post(`/safety-escalations/${id}/request-legal-review`, { reason }),
};

export default escalationService;