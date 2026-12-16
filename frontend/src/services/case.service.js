import api from './api';

const caseService = {
  getAll: (params) =>
    api.get('/cases', { params }),

  getById: (id) =>
    api.get(`/cases/${id}`),

  create: (data) =>
    api.post('/cases', data),

  update: (id, data) =>
    api.put(`/cases/${id}`, data),

  delete: (id, data) =>
    api.delete(`/cases/${id}`, { data }),

  getStats: () =>
    api.get('/cases/stats'),

  assign: (id, assignments) =>
    api.post(`/cases/${id}/assign`, { assignments }),

  getTeam: (id) =>
    api.get(`/cases/${id}/team`),

  addInvestigator: (id, userId) =>
    api.post(`/cases/${id}/investigators`, { userId }),

  removeInvestigator: (id, userId) =>
    api.delete(`/cases/${id}/investigators/${userId}`),

  addNote: (id, text) =>
    api.post(`/cases/${id}/notes`, { text }),

  getTimeline: (id) =>
    api.get(`/cases/${id}/timeline`),

  getNotes: (id) =>
    api.get(`/cases/${id}/notes`),

  getActivity: (id) =>
    api.get(`/cases/${id}/activity`),

  close: (id, data) =>
    api.post(`/cases/${id}/close`, data),

  archive: (id, reason) =>
    api.post(`/cases/${id}/archive`, { reason }),

  reopen: (id, reason) =>
    api.post(`/cases/${id}/reopen`, { reason }),

  saveInvestigationReport: (id, data) =>
    api.put(`/cases/${id}/investigation-report`, data),

  submitInvestigationReport: (id) =>
    api.post(`/cases/${id}/investigation-report/submit`),
};

export default caseService;