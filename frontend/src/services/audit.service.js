import api from './api';

const auditService = {
  getLogs: (params) => api.get('/audit', { params }),
  exportLogs: () => api.get('/audit/export'),
  getStats: (params) => api.get('/audit/stats', { params }),
  getIntegrity: () => api.get('/audit/integrity'),
};

export default auditService;