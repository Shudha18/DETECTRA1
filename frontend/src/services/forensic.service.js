import api from './api';

const forensicService = {
  list: (params) =>
    api.get('/forensic-requests', { params }),

  getById: (id) =>
    api.get(`/forensic-requests/${id}`),

  create: (caseId, data) =>
    api.post(`/forensic-requests/case/${caseId}`, data),

  assign: (id, data) =>
    api.post(`/forensic-requests/${id}/assign`, data),

  accept: (id) =>
    api.post(`/forensic-requests/${id}/accept`),

  start: (id) =>
    api.post(`/forensic-requests/${id}/start`),

  recordFindings: (id, data) =>
    api.put(`/forensic-requests/${id}/findings`, data),

  complete: (id) =>
    api.post(`/forensic-requests/${id}/complete`),
};

export default forensicService;