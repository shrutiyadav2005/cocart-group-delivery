import axios, { AxiosRequestConfig } from 'axios';

const baseUrl = import.meta.env.VITE_API_URL
  ? `${String(import.meta.env.VITE_API_URL).replace(/\/$/, '')}/api`
  : '/api';

export const api = axios.create({
  baseURL: baseUrl,
  timeout: 60000,
});

interface RetryableRequestConfig extends AxiosRequestConfig {
  _retryCount?: number;
}

const COLD_START_STATUS_CODES = new Set([502, 503, 504]);
const MAX_COLD_START_RETRIES = 2;

let wakePromise: Promise<void> | null = null;

/**
 * Sends a deduplicated health ping to wake the Render free-tier backend early.
 */
export function wakeBackend(): Promise<void> {
  if (!wakePromise) {
    wakePromise = api
      .get('/health', { timeout: 60000, _retryCount: MAX_COLD_START_RETRIES } as RetryableRequestConfig)
      .then(() => undefined)
      .catch(() => undefined)
      .finally(() => {
        wakePromise = null;
      });
  }
  return wakePromise;
}

function canRetryOnColdStart(config: RetryableRequestConfig | undefined, err: unknown): boolean {
  if (!config || !axios.isAxiosError(err)) return false;
  const retries = config._retryCount ?? 0;
  if (retries >= MAX_COLD_START_RETRIES) return false;

  const url = String(config.url ?? '');
  if (url.endsWith('/health')) return false;

  const method = String(config.method ?? 'get').toLowerCase();
  const isReadRequest = method === 'get' || method === 'head';
  const isLoginRequest = method === 'post' && url.endsWith('/auth/login');
  const isRegisterRequest = method === 'post' && url.endsWith('/auth/register');

  if (!isReadRequest && !isLoginRequest && !isRegisterRequest) {
    return false;
  }

  const status = err.response?.status;
  const isGatewayOrWarmup = status !== undefined && COLD_START_STATUS_CODES.has(status);
  const isTimeout = err.code === 'ECONNABORTED' || err.message.toLowerCase().includes('timeout');
  const isNetworkDrop = !err.response && !isTimeout;

  // Never retry registration after a timeout in case the user was already created
  if (isRegisterRequest && isTimeout) {
    return false;
  }

  return isGatewayOrWarmup || isNetworkDrop || isTimeout;
}

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('cocart_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = axios.isAxiosError(error)
      ? (error.config as RetryableRequestConfig | undefined)
      : undefined;

    if (canRetryOnColdStart(config, error) && config) {
      config._retryCount = (config._retryCount ?? 0) + 1;
      await wakeBackend();
      await new Promise((resolve) => setTimeout(resolve, 2000));
      return api.request(config);
    }

    return Promise.reject(error);
  }
);

export function extractErrorMessage(err: unknown, fallback = 'Something went wrong'): string {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    if (err.code === 'ECONNABORTED' || err.message.toLowerCase().includes('timeout')) {
      return 'Server took too long to respond (free-tier backend may be waking up). Please wait a few seconds and try again.';
    }
    if (
      err.code === 'ERR_NETWORK' ||
      !err.response ||
      (status !== undefined && COLD_START_STATUS_CODES.has(status))
    ) {
      return 'Server is waking up or temporarily unreachable. Please wait 15–30 seconds and try again.';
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
