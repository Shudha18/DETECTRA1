import api from './api';

const securityService = {
  getConfig: () => api.get('/security/config'),
  getAlerts: (params) => api.get('/security/alerts', { params }),
  acknowledgeAlert: (id) => api.post(`/security/alerts/${id}/acknowledge`),
  resolveAlert: (id, resolution) => api.post(`/security/alerts/${id}/resolve`, { resolution }),
};

export default securityService;