export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export const apiBaseUrl = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
const ACCESS_KEY = 'jaynstan.access-token';
const REFRESH_KEY = 'jaynstan.refresh-token';
let refreshInFlight: Promise<string | null> | null = null;

export function apiUrl(path: string): string {
  return `${apiBaseUrl}/api${path.startsWith('/') ? path : `/${path}`}`;
}

export async function apiRequest<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const response = await performRequest(path, options, token);
  if (response.ok || response.status !== 401 || !token || path === '/auth/refresh' || path === '/auth/logout') {
    return readResponse<T>(response);
  }
  const nextToken = await refreshAccessToken();
  if (!nextToken) {
    window.dispatchEvent(new Event('jaynstan:session-expired'));
    return readResponse<T>(response);
  }
  window.dispatchEvent(new CustomEvent('jaynstan:session-refreshed', { detail: { accessToken: nextToken } }));
  return readResponse<T>(await performRequest(path, options, nextToken));
}

async function performRequest(path: string, options: RequestInit, token?: string): Promise<Response> {
  const headers = new Headers(options.headers);
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData) && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }

  return fetch(apiUrl(path), { ...options, headers });
}

async function readResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json') ? await response.json() : null;
  if (!response.ok) {
    const message = data?.message;
    throw new ApiError(Array.isArray(message) ? message.join(', ') : message || `Request failed (${response.status})`, response.status);
  }
  return data as T;
}

async function refreshAccessToken(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refreshToken = localStorage.getItem(REFRESH_KEY);
      if (!refreshToken) return null;
      try {
        const response = await fetch(apiUrl('/auth/refresh'), {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken }),
        });
        if (!response.ok) throw new Error('Refresh failed');
        const result = await response.json() as { accessToken: string; refreshToken: string };
        localStorage.setItem(ACCESS_KEY, result.accessToken);
        localStorage.setItem(REFRESH_KEY, result.refreshToken);
        return result.accessToken;
      } catch {
        localStorage.removeItem(ACCESS_KEY);
        localStorage.removeItem(REFRESH_KEY);
        return null;
      }
    })().finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}
