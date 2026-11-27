import type { ApiErrorBody, AuthResponse } from '@krama/shared';

const BASE = '/api/v1';

/** Thrown for every non-2xx response. `body` follows the API's standard error shape. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
    this.name = 'ApiError';
  }

  get code() {
    return this.body.code;
  }
}

/**
 * The access token lives only in memory (never localStorage), so a XSS bug can't
 * walk away with a long-lived credential. On page load we get a new one via the
 * httpOnly refresh cookie (see AuthProvider).
 */
let accessToken: string | null = null;
let onSessionEnded: (() => void) | null = null;

export const session = {
  set(token: string | null) {
    accessToken = token;
  },
  /** Called when a refresh fails mid-session, so the app can show the login screen. */
  onEnded(handler: () => void) {
    onSessionEnded = handler;
  },
};

/**
 * Only one refresh at a time. Refresh tokens rotate on every use and reusing an old one
 * signs the user out everywhere, so parallel 401s must share a single refresh request.
 */
let refreshing: Promise<AuthResponse | null> | null = null;

export function refreshSession(): Promise<AuthResponse | null> {
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (!res.ok) return null;
      const body = (await res.json()) as AuthResponse;
      accessToken = body.accessToken;
      return body;
    } catch {
      return null;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Skip the automatic refresh-and-retry (used by auth endpoints themselves). */
  noRetry?: boolean;
  signal?: AbortSignal;
  /** Extra headers, e.g. Idempotency-Key for payments. */
  headers?: Record<string, string>;
}

/**
 * Downloads a generated file (CSV/XLSX export) with the access token, then hands it to the
 * browser's save dialog. A plain <a href> can't send the Authorization header.
 */
export async function downloadFile(path: string): Promise<void> {
  const send = () =>
    fetch(`${BASE}${path}`, {
      credentials: 'same-origin',
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
  let res = await send();
  if (res.status === 401 && accessToken && (await refreshSession())) res = await send();
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(
      res.status,
      body ?? {
        statusCode: res.status,
        code: 'DOWNLOAD_FAILED',
        message: 'The download failed. Please try again.',
        timestamp: new Date().toISOString(),
        path,
      },
    );
  }
  const name =
    /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'download';
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const send = () =>
    fetch(`${BASE}${path}`, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      signal: options.signal,
      headers: {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...options.headers,
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

  let res = await send();
  if (res.status === 401 && !options.noRetry && accessToken) {
    const refreshed = await refreshSession();
    if (refreshed) {
      res = await send();
    } else {
      accessToken = null;
      onSessionEnded?.();
    }
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data ?? {
        statusCode: res.status,
        code: 'NETWORK_ERROR',
        message: 'Something went wrong. Please try again.',
        timestamp: new Date().toISOString(),
        path,
      },
    );
  }
  return data as T;
}
