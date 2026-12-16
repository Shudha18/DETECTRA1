import api from './api';

const adminService = {
  getDashboard: () => api.get('/admin/dashboard'),
};

export default adminService;