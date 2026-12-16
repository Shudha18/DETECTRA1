import api from './api';

// Module 7 — dynamic multi-level workflow & approval engine.
// All endpoints live under /workflow (see backend/src/routes/workflow.routes.js).
const workflowService = {
  // ---- definitions ----
  listDefinitions: (params) =>
    api.get('/workflow/definitions', { params }),

  getDefinition: (id) =>
    api.get(`/workflow/definitions/${id}`),

  resolveDefinitions: (body) =>
    api.post('/workflow/definitions/resolve', body),

  createDefinition: (body) =>
    api.post('/workflow/definitions', body),

  updateDefinition: (id, body) =>
    api.put(`/workflow/definitions/${id}`, body),

  deactivateDefinition: (id) =>
    api.delete(`/workflow/definitions/${id}`),

  // ---- instances ----
  startWorkflow: (entityType, entityId) =>
    api.post('/workflow/start', { entityType, entityId }),

  getInstance: (id) =>
    api.get(`/workflow/instances/${id}`),

  getInstanceByEntity: (entityType, entityId) =>
    api.get(`/workflow/instances/entity/${entityType}/${entityId}`),

  listInstances: (params) =>
    api.get('/workflow/instances', { params }),

  listPending: (params) =>
    api.get('/workflow/instances/pending', { params }),

  listStartable: (params) =>
    api.get('/workflow/startable', { params }),

  getStats: () =>
    api.get('/workflow/stats'),

  getHistory: (id) =>
    api.get(`/workflow/instances/${id}/history`),

  performAction: (id, action, payload = {}) =>
    api.post(`/workflow/instances/${id}/action`, { action, ...payload }),

  // ---- delegation ----
  listDelegations: () =>
    api.get('/workflow/delegations'),

  delegateWorkflow: (body) =>
    api.post('/workflow/delegations', body),

  revokeDelegation: (id) =>
    api.post(`/workflow/delegations/${id}/revoke`),
};

export default workflowService;