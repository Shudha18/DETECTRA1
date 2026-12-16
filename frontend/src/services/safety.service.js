import api from './api';

const safetyService = {
  triggerSOS: (data) =>
    api.post('/safety/sos', data),

  getSafeJourneys: (params) =>
    api.get('/safety/journeys', { params }),

  createSafeJourney: (data) =>
    api.post('/safety/journeys', data),

  updateSafeJourney: (id, data) =>
    api.put(`/safety/journeys/${id}`, data),

  endSafeJourney: (id) =>
    api.post(`/safety/journeys/${id}/end`),

  getEmergencyContacts: () =>
    api.get('/safety/contacts'),

  updateEmergencyContacts: (data) =>
    api.put('/safety/contacts', data),

  getAlertHistory: (params) =>
    api.get('/safety/alerts', { params }),

  respondToAlert: (id, data) =>
    api.post(`/safety/alerts/${id}/respond`, data),
};

export default safetyService;
