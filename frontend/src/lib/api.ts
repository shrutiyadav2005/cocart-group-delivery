import axios from 'axios';

const baseUrl = import.meta.env.VITE_API_URL
  ? `${String(import.meta.env.VITE_API_URL).replace(/\/$/, '')}/api`
  : '/api';

export const api = axios.create({
  baseURL: baseUrl,
  timeout: 60000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('cocart_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function extractErrorMessage(err: unknown, fallback = 'Something went wrong'): string {
  if (axios.isAxiosError(err)) {
    if (err.code === 'ECONNABORTED' || err.message.toLowerCase().includes('timeout')) {
      return 'Server took too long to respond (free-tier backend may be waking up). Please wait a few seconds and try again.';
    }
    const data = err.response?.data as { error?: string; details?: Array<{ message?: string }> } | undefined;
    if (data?.details && data.details.length > 0 && data.details[0]?.message) {
      return `${data.error ?? 'Validation error'}: ${data.details[0].message}`;
    }
    if (data?.error) return data.error;
    if (err.message) return err.message;
  }
  if (err instanceof Error) return err.message;
  return fallback;
}
