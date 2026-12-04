import axios from 'axios';

const api = axios.create({
  baseURL: '/api/v1',
  headers: { 'Content-Type': 'application/json' },
});

// Attach JWT token from localStorage if available
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('pharmaguard_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export default api;
