import { getAccessToken, setAccessToken } from './session.js';

const configuredBaseUrl = import.meta.env?.VITE_API_BASE_URL ?? '/api/v1';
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
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Skip the automatic refresh-and-retry on 401 (used by the refresh call itself). */
  skipAuthRetry?: boolean;
}

interface RefreshFlight {
  controller: AbortController;
  promise: Promise<boolean>;
  waiters: number;
  settled: boolean;
}

let refreshFlight: RefreshFlight | null = null;

function startRefresh(): RefreshFlight {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10_000);
  const flight: RefreshFlight = {
    controller,
    promise: Promise.resolve(false),
    waiters: 0,
    settled: false,
  };
  flight.promise = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) return false;
      const payload = await response.json() as ApiResponse<{ accessToken: string }>;
      if (!payload.data?.accessToken) return false;
      setAccessToken(payload.data.accessToken);
      return true;
    } catch {
      return false;
    } finally {
      window.clearTimeout(timeout);
      flight.settled = true;
      if (refreshFlight === flight) refreshFlight = null;
    }
  })();
  refreshFlight = flight;
  return flight;
}

function makeAbortError(): DOMException {
  return new DOMException('The request was aborted.', 'AbortError');
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function waitForSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(makeAbortError());
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    const onAbort = () => {
      cleanup();
      reject(makeAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => { cleanup(); resolve(value); },
      (error: unknown) => { cleanup(); reject(error); },
    );
  });
}

function retryAfterSeconds(header: string | null): number | undefined {
  if (!header) return undefined;
  const numericSeconds = Number(header);
  if (Number.isFinite(numericSeconds) && numericSeconds >= 0) {
    return Math.max(1, Math.ceil(numericSeconds));
  }
  const dateMs = Date.parse(header);
  if (Number.isNaN(dateMs)) return undefined;
  return Math.max(1, Math.ceil((dateMs - Date.now()) / 1000));
}

async function tryRefresh(signal: AbortSignal): Promise<boolean> {
  const flight = refreshFlight ?? startRefresh();
  flight.waiters += 1;
  try {
    return await waitForSignal(flight.promise, signal);
  } finally {
    flight.waiters -= 1;
    if (!flight.settled && flight.waiters === 0) flight.controller.abort();
  }
}

async function execute<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  options: ApiRequestOptions,
  signal: AbortSignal,
): Promise<ApiResponse<T>> {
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
      signal,
    });

    const contentType = response.headers.get('content-type');
    let payload: ApiResponse<T> | null = null;
    if (contentType?.includes('application/json')) {
      try {
        payload = await response.json() as ApiResponse<T>;
      } catch (error) {
        if (isAbortError(error)) throw error;
        if (response.ok) {
          throw new ApiError(response.status, 'The server returned an invalid response.', 'INVALID_RESPONSE');
        }
      }
    }

    if (!response.ok) {
      const code = payload?.error?.code ?? 'REQUEST_FAILED';
      const retrySeconds = retryAfterSeconds(response.headers.get('Retry-After'));
      const message = code === 'AI_QUOTA_EXHAUSTED'
        ? `AI usage is unavailable right now. ${retrySeconds
          ? `Try again in about ${retrySeconds} seconds, or `
          : 'Please try again later, or '}check your account's AI quota.`
        : response.status === 500
          ? 'CareerPilot could not complete this request. Please try again shortly.'
          : payload?.error?.message ?? payload?.message ?? 'The request could not be completed.';
      throw new ApiError(
        response.status,
        message,
        code,
      );
    }

    if (!payload) {
      throw new ApiError(response.status, 'The server returned an invalid response.', 'INVALID_RESPONSE');
    }

    return payload;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (isAbortError(error)) throw error;
    throw new ApiError(0, 'Unable to reach the CareerPilot API.', 'NETWORK_ERROR');
  }
}

async function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiResponse<T>> {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? 10_000);
  const abortFromCaller = () => controller.abort();
  options.signal?.addEventListener('abort', abortFromCaller, { once: true });
  if (options.signal?.aborted) controller.abort();

  const executeRequest = () => waitForSignal(
    execute<T>(method, path, options, controller.signal),
    controller.signal,
  );

  try {
    try {
      return await executeRequest();
    } catch (error) {
      if (
        error instanceof ApiError
        && error.status === 401
        && !options.skipAuthRetry
        && !['/auth/login', '/auth/register', '/auth/refresh'].includes(path)
        && await tryRefresh(controller.signal)
      ) {
        return await executeRequest();
      }
      throw error;
    }
  } catch (error) {
    if (options.signal?.aborted) {
      throw new ApiError(0, 'The request was cancelled.', 'REQUEST_CANCELLED');
    }
    if (timedOut) {
      throw new ApiError(408, 'This request took too long. Please try again.', 'REQUEST_TIMEOUT');
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abortFromCaller);
  }
}

export const apiClient = {
  get: <T>(path: string, options?: ApiRequestOptions) => request<T>('GET', path, options),
  post: <T>(path: string, body?: unknown, options?: ApiRequestOptions) => request<T>('POST', path, { ...options, body }),
  put: <T>(path: string, body?: unknown, options?: ApiRequestOptions) => request<T>('PUT', path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: ApiRequestOptions) => request<T>('PATCH', path, { ...options, body }),
  delete: <T>(path: string, options?: ApiRequestOptions) => request<T>('DELETE', path, options),
};