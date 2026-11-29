import { getAccessToken, setAccessToken } from './session.js';

const configuredBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';
const API_BASE_URL = configuredBaseUrl.replace(/\/+$/, '');

export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data?: T;
  error?: {
    code: string;
    message: string;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, message: string, code = 'REQUEST_FAILED') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

interface ApiRequestOptions {
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** Skip the automatic refresh-and-retry on 401 (used by the refresh call itself). */
  skipAuthRetry?: boolean;
}

let refreshPromise: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) return false;
        const payload = await response.json() as ApiResponse<{ accessToken: string }>;
        if (!payload.data?.accessToken) return false;
        setAccessToken(payload.data.accessToken);
        return true;
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

async function execute<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  options: ApiRequestOptions,
): Promise<ApiResponse<T>> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);

  try {
    const token = getAccessToken();
    const response = await fetch(`${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`, {
      method,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type');
    const payload = contentType?.includes('application/json')
      ? await response.json() as ApiResponse<T>
      : null;

    if (!response.ok) {
      throw new ApiError(
        response.status,
        payload?.error?.message ?? payload?.message ?? 'The request could not be completed.',
        payload?.error?.code ?? 'REQUEST_FAILED',
      );
    }

    if (!payload) {
      throw new ApiError(response.status, 'The server returned an invalid response.', 'INVALID_RESPONSE');
    }

    return payload;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError(408, 'The request timed out.', 'REQUEST_TIMEOUT');
    }
    throw new ApiError(0, 'Unable to reach the CareerPilot API.', 'NETWORK_ERROR');
  } finally {
    window.clearTimeout(timeout);
  }
}

async function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiResponse<T>> {
  try {
    return await execute<T>(method, path, options);
  } catch (error) {
    if (
      error instanceof ApiError
      && error.status === 401
      && !options.skipAuthRetry
        && !['/auth/login', '/auth/register', '/auth/refresh'].includes(path)
      && await tryRefresh()
    ) {
      return execute<T>(method, path, options);
    }
    throw error;
  }
}

export const apiClient = {
  get: <T>(path: string, options?: ApiRequestOptions) => request<T>('GET', path, options),
  post: <T>(path: string, body?: unknown, options?: ApiRequestOptions) => request<T>('POST', path, { ...options, body }),
  put: <T>(path: string, body?: unknown, options?: ApiRequestOptions) => request<T>('PUT', path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: ApiRequestOptions) => request<T>('PATCH', path, { ...options, body }),
  delete: <T>(path: string, options?: ApiRequestOptions) => request<T>('DELETE', path, options),
};