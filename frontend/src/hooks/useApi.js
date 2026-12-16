import { useState, useCallback } from 'react';
import api from '../services/api';

export default function useApi() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const request = useCallback(async (method, url, data = null, config = {}) => {
    setLoading(true);
    setError(null);
    try {
      let response;
      switch (method) {
        case 'GET':
          response = await api.get(url, config);
          break;
        case 'POST':
          response = await api.post(url, data, config);
          break;
        case 'PUT':
          response = await api.put(url, data, config);
          break;
        case 'PATCH':
          response = await api.patch(url, data, config);
          break;
        case 'DELETE':
          response = await api.delete(url, config);
          break;
        default:
          throw new Error(`Unsupported method: ${method}`);
      }
      return response.data;
    } catch (err) {
      const message = err.response?.data?.message || err.message || 'An error occurred';
      setError(message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  const get = useCallback((url, config) => request('GET', url, null, config), [request]);
  const post = useCallback((url, data, config) => request('POST', url, data, config), [request]);
  const put = useCallback((url, data, config) => request('PUT', url, data, config), [request]);
  const patch = useCallback((url, data, config) => request('PATCH', url, data, config), [request]);
  const del = useCallback((url, config) => request('DELETE', url, null, config), [request]);

  return {
    api,
    loading,
    error,
    get,
    post,
    put,
    patch,
    del,
  };
}
