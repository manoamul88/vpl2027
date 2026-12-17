// Holds the signed session token strictly in JavaScript memory (never in localStorage/sessionStorage).
let memoryToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function setOnUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (memoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  const response = await fetch(input, {
    ...init,
    headers,
  });
  if (response.status === 401 && unauthorizedHandler) {
    unauthorizedHandler();
  }
  const method = (init.method ?? 'GET').toUpperCase();
  const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
  if (response.ok && method !== 'GET' && url.includes('/api/admin/')) {
    window.dispatchEvent(new Event('vpl:state-dirty'));
  }
  return response;
}
