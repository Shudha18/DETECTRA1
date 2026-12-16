import api from './api';

const emergencyService = {
  /* ------------------------------ events -------------------------------- */
  listEvents: (params) => api.get('/emergency', { params }),
  /* The caller's OWN reports. `/emergency` is the responder feed and answers 403
   * for a woman, so her own history and her "already have an open SOS" check use
   * this owner-scoped route instead. */
  listMyEvents: (params) => api.get('/emergency/mine', { params }),
  getEvent: (eventId) => api.get(`/emergency/${eventId}`),
  triggerEvent: (data) => api.post('/emergency/trigger', data),
  evaluateTimers: () => api.get('/emergency/evaluate'),
  patterns: (params) => api.get('/emergency/patterns', { params }),

  acknowledge: (eventId) => api.post(`/emergency/${eventId}/acknowledge`),
  respond: (eventId) => api.post(`/emergency/${eventId}/respond`),
  assignResponder: (eventId, responderId) => api.post(`/emergency/${eventId}/assign`, { responderId }),
  escalate: (eventId, reason = '') => api.post(`/emergency/${eventId}/escalate`, { reason }),
  markSafe: (eventId) => api.post(`/emergency/${eventId}/mark-safe`),
  resolve: (eventId) => api.post(`/emergency/${eventId}/resolve`),
  cancel: (eventId, reason = '') => api.post(`/emergency/${eventId}/cancel`, { reason }),

  shareLocation: (eventId, location) => api.post(`/emergency/${eventId}/share-location`, location),
  stopLocationShare: (eventId) => api.post(`/emergency/${eventId}/stop-location`),
  areYouSafe: (eventId, response) => api.post(`/emergency/${eventId}/are-you-safe`, { response }),

  generateAdvisory: (eventId) => api.post(`/emergency/${eventId}/advisory`),
  priorityOverride: (eventId, priority, reason = '') =>
    api.post(`/emergency/${eventId}/priority`, { priority, reason }),

  addEvidence: (eventId, data, file) => {
    const form = new FormData();
    Object.entries(data || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null) form.append(k, v);
    });
    form.append('file', file);
    return api.post(`/emergency/${eventId}/evidence`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  listEvidence: (eventId) => api.get(`/emergency/${eventId}/evidence`),

  /* ---------------------------- contacts -------------------------------- */
  listContacts: () => api.get('/emergency-contacts'),
  createContact: (data) => api.post('/emergency-contacts', data),
  updateContact: (contactId, data) => api.put(`/emergency-contacts/${contactId}`, data),
  removeContact: (contactId) => api.delete(`/emergency-contacts/${contactId}`),

  /* ---------------------------- journeys -------------------------------- */
  listJourneys: (params) => api.get('/safe-journeys', { params }),
  journeyOptions: () => api.get('/safe-journeys/options'),
  startJourney: (data) => api.post('/safe-journeys', data),
  checkInJourney: (journeyId, data) => api.post(`/safe-journeys/${journeyId}/check-in`, data),
  // "I'm still travelling": a check-in that re-bases the expected arrival when
  // she is running late.
  stillTravelling: (journeyId, data = {}) => api.post(`/safe-journeys/${journeyId}/still-travelling`, data),
  reportUnsafe: (journeyId, data = {}) => api.post(`/safe-journeys/${journeyId}/unsafe`, data),
  completeJourney: (journeyId, data = {}) => api.post(`/safe-journeys/${journeyId}/complete`, data),
  // Operational dashboard counts. Aggregates only — no identities, no locations.
  responderDashboard: () => api.get('/emergency/responder/dashboard'),
  abortJourney: (journeyId, reason = '') => api.post(`/safe-journeys/${journeyId}/abort`, { reason }),

  /* ---------------- overdue attention (responder side) ----------------- */
  // ATTENTION ONLY. A late journey is not an emergency, and none of these
  // routes create an event, a case, or any contact with anyone.
  overdueAttention: (params) => api.get('/emergency/attention/overdue', { params }),
  acknowledgeAttention: (journeyId) => api.post(`/emergency/attention/${journeyId}/acknowledge`),
  escalateAttention: (journeyId, reason) => api.post(`/emergency/attention/${journeyId}/escalate`, { reason }),

  /* ------------------------ address lookup ------------------------------ */
  // Coordinates captured by the DEVICE -> a human-readable address, resolved
  // server-side so no Google key ever reaches the browser. The server returns
  // an honest `configured:false` / `resolved:false` rather than inventing one.
  reverseGeocode: (lat, lng) => api.get('/geo/reverse', { params: { lat, lng } }),

  /* --------------------- case linkage (response team) ------------------- */
  linkCase: (eventId, caseId) => api.post(`/emergency/${eventId}/link-case`, { caseId }),
};

export default emergencyService;