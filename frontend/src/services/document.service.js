import api from './api';

const documentService = {
  getAll: (params) =>
    api.get('/documents', { params }),

  getById: (id) =>
    api.get(`/documents/${id}`),

  upload: (data) =>
    api.post('/documents', data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),

  update: (id, data) =>
    api.put(`/documents/${id}`, data),

  remove: (id) =>
    api.delete(`/documents/${id}`),

  download: (id) =>
    api.get(`/documents/${id}/download`, { responseType: 'blob' }),

  preview: (id) =>
    api.get(`/documents/${id}/preview`, { responseType: 'blob' }),

  getVersions: (id) =>
    api.get(`/documents/${id}/versions`),

  createVersion: (id, data) =>
    api.post(`/documents/${id}/versions`, data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),

  verify: (id, action, notes) =>
    api.post(`/documents/${id}/verify`, { action, notes }),

  archive: (id) =>
    api.post(`/documents/${id}/archive`),

  verifyIntegrity: (id) =>
    api.post(`/documents/${id}/verify-integrity`),

  getActivity: (id) =>
    api.get(`/documents/${id}/activity`),

  // ---- AI-assisted processing (Module 6) ----
  aiProcess: (id) =>
    api.post(`/documents/${id}/ai/process`),

  getAiStatus: (id) =>
    api.get(`/documents/${id}/ai`),

  getAiOcr: (id) =>
    api.get(`/documents/${id}/ai/ocr`),

  getAiAnalysis: (id) =>
    api.get(`/documents/${id}/ai/analysis`),

  aiReprocess: (id) =>
    api.post(`/documents/${id}/ai/reprocess`),
};

export default documentService;