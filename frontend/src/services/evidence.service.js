import api from './api';

const evidenceService = {
  getAll: (params) =>
    api.get('/evidence', { params }),

  getById: (id) =>
    api.get(`/evidence/${id}`),

  getDashboard: () =>
    api.get('/evidence/dashboard'),

  register: (data) =>
    api.post('/evidence', data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),

  update: (id, data) =>
    api.put(`/evidence/${id}`, data),

  remove: (id) =>
    api.delete(`/evidence/${id}`),

  download: (id) =>
    api.get(`/evidence/${id}/download`, { responseType: 'blob' }),

  preview: (id) =>
    api.get(`/evidence/${id}/preview`, { responseType: 'blob' }),

  getCustody: (id, params) =>
    api.get(`/evidence/${id}/custody`, { params }),

  getActivity: (id) =>
    api.get(`/evidence/${id}/activity`),

  transfer: (id, data) =>
    api.post(`/evidence/${id}/transfer`, data),

  accept: (id, data) =>
    api.post(`/evidence/${id}/accept`, data),

  release: (id, data) =>
    api.post(`/evidence/${id}/release`, data),

  returnEvidence: (id, data) =>
    api.post(`/evidence/${id}/return`, data),

  startExamination: (id, data) =>
    api.post(`/evidence/${id}/examination/start`, data),

  completeExamination: (id, data) =>
    api.post(`/evidence/${id}/examination/complete`, data),

  seal: (id, data) =>
    api.post(`/evidence/${id}/seal`, data),

  unseal: (id, data) =>
    api.post(`/evidence/${id}/unseal`, data),

  verifyIntegrity: (id) =>
    api.post(`/evidence/${id}/verify-integrity`),

  verifyChain: (id) =>
    api.post(`/evidence/${id}/verify-chain`),

  archive: (id, data) =>
    api.post(`/evidence/${id}/archive`, data),
};

export default evidenceService;