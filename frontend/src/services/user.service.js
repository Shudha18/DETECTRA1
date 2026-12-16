import api from './api';

const userService = {
  getAll: (params) => api.get('/users', { params }),
  getById: (id) => api.get(`/users/${id}`),
  getRoles: () => api.get('/users/roles'),
  getPermissionMatrix: () => api.get('/users/permissions/matrix'),
  getStats: () => api.get('/users/stats'),
  create: (data) => api.post('/users', data),
  update: (id, data) => api.put(`/users/${id}`, data),
  changeRole: (id, role) => api.put(`/users/${id}/role`, { role }),
  setStatus: (id, isActive) => api.put(`/users/${id}/status`, { isActive }),
  updatePermissions: (id, permissions) => api.put(`/users/${id}/permissions`, { permissions }),
  deactivate: (id) => api.delete(`/users/${id}`),
  getByRole: (role, params) => api.get(`/users/role/${role}`, { params }),
  getAssignable: () => api.get('/users/assignable'),
};

export default userService;