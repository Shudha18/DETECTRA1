import api from './api';

const sharingService = {
  getResourceShares: (params) => api.get('/sharing', { params }),
  shareResource: (data) => api.post('/sharing', data),
  revokeShare: (shareId) => api.delete(`/sharing/${shareId}`),

  listCases: (params) => api.get('/cases', { params }),
  listDocuments: (params) => api.get('/documents', { params }),
  listAudit: (params) => api.get('/audit', { params }),
};

export default sharingService;