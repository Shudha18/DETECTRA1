import api from './api';

export const search = async (query, options = {}) => {
  const response = await api.post('/ai/search', { query, ...options });
  return response.data;
};

export const ragQuery = async (question, options = {}) => {
  const response = await api.post('/ai/rag', { question, ...options });
  return response.data;
};

export const summarize = async (text, caseId = null) => {
  const response = await api.post('/ai/summarize', { text, caseId });
  return response.data;
};

export const detectContradictions = async (documents) => {
  const response = await api.post('/ai/contradiction', { documents });
  return response.data;
};

export const getConversations = async (caseId = null) => {
  const params = caseId ? { caseId } : {};
  const response = await api.get('/ai/conversations', { params });
  return response.data;
};

export const createConversation = async (caseId = null, title = 'New Conversation') => {
  const response = await api.post('/ai/conversations', { caseId, title });
  return response.data;
};

export const getConversation = async (conversationId) => {
  const response = await api.get(`/ai/conversations/${conversationId}`);
  return response.data;
};

export const deleteConversation = async (conversationId) => {
  const response = await api.delete(`/ai/conversations/${conversationId}`);
  return response.data;
};

const aiSearchService = {
  search,
  ragQuery,
  summarize,
  detectContradictions,
  getConversations,
  createConversation,
  getConversation,
  deleteConversation,
};

export default aiSearchService;
