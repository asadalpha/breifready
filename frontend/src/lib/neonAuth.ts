export interface AuthUser {
  id: string;
  email: string;
  name?: string | null;
}

export interface AuthSessionState {
  user: AuthUser | null;
  jwt: string | null;
}

const NEON_AUTH_URL = (import.meta.env.VITE_NEON_AUTH_URL ?? '').replace(/\/$/, '');
const TOKEN_STORAGE_KEY = 'briefready:neon_session_token:v1';

export const isNeonAuthConfigured = Boolean(NEON_AUTH_URL);

function getStoredSessionToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredSessionToken(token: string | null): void {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

async function authFetch(path: string, init?: RequestInit): Promise<Response> {
  if (!NEON_AUTH_URL) {
    throw new Error('Neon Auth is not configured.');
  }
  const storedToken = getStoredSessionToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  if (storedToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${storedToken}`;
  }
  return fetch(`${NEON_AUTH_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers,
  });
}

async function parseAuthError(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body?.message === 'string') return body.message;
    if (typeof body?.error === 'string') return body.error;
  } catch {
    // ignore
  }
  return fallback;
}

export async function fetchJwtToken(): Promise<string | null> {
  if (!NEON_AUTH_URL) return null;
  try {
    const res = await authFetch('/token', { method: 'GET' });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.token === 'string' ? data.token : null;
  } catch {
    return null;
  }
}

export async function getAuthSession(): Promise<AuthSessionState> {
  if (!NEON_AUTH_URL) return { user: null, jwt: null };
  try {
    const res = await authFetch('/get-session', { method: 'GET' });
    if (!res.ok) return { user: null, jwt: null };

    const headerJwt = res.headers.get('set-auth-jwt');
    const data = await res.json();
    const user = data?.user
      ? { id: String(data.user.id), email: String(data.user.email), name: data.user.name }
      : null;

    if (!user) return { user: null, jwt: null };

    const jwt = headerJwt || (await fetchJwtToken());
    return { user, jwt };
  } catch {
    return { user: null, jwt: null };
  }
}

export async function signInWithEmail(email: string, password: string): Promise<AuthSessionState> {
  const res = await authFetch('/sign-in/email', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(await parseAuthError(res, 'Sign in failed. Check your email and password.'));
  }
  const sessionToken = res.headers.get('set-auth-token');
  const data = await res.json();
  if (sessionToken) {
    setStoredSessionToken(sessionToken);
  } else if (typeof data?.token === 'string') {
    setStoredSessionToken(data.token);
  }
  const headerJwt = res.headers.get('set-auth-jwt');
  const jwt = headerJwt || (await fetchJwtToken());
  const user = data?.user
    ? { id: String(data.user.id), email: String(data.user.email), name: data.user.name }
    : null;
  if (!user) {
    return getAuthSession();
  }
  return { user, jwt };
}

export async function signUpWithEmail(
  name: string,
  email: string,
  password: string,
): Promise<AuthSessionState> {
  const res = await authFetch('/sign-up/email', {
    method: 'POST',
    body: JSON.stringify({
      name: name.trim() || email.split('@')[0] || 'User',
      email,
      password,
    }),
  });
  if (!res.ok) {
    throw new Error(await parseAuthError(res, 'Could not create account.'));
  }
  const sessionToken = res.headers.get('set-auth-token');
  const data = await res.json();
  if (sessionToken) {
    setStoredSessionToken(sessionToken);
  } else if (typeof data?.token === 'string') {
    setStoredSessionToken(data.token);
  }
  const headerJwt = res.headers.get('set-auth-jwt');
  const jwt = headerJwt || (await fetchJwtToken());
  const user = data?.user
    ? { id: String(data.user.id), email: String(data.user.email), name: data.user.name }
    : null;
  if (!user) {
    return getAuthSession();
  }
  return { user, jwt };
}

export async function signOutFromNeon(): Promise<void> {
  try {
    if (NEON_AUTH_URL) {
      await authFetch('/sign-out', { method: 'POST', body: '{}' });
    }
  } finally {
    setStoredSessionToken(null);
  }
}
