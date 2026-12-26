// Email/password auth against the local SQLite backend, shaped like the
// small slice of firebase/auth the app used.
import {API_BASE, getAuthToken, setAuthToken} from './localdb';

export interface LocalUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  emailVerified: boolean;
  isAnonymous: boolean;
  tenantId: null;
  providerData: {providerId: string; email: string | null}[];
}

type AuthListener = (user: LocalUser | null) => void;

const listeners = new Set<AuthListener>();
let currentUser: LocalUser | null = null;

function makeUser(uid: string, email: string, displayName?: string): LocalUser {
  return {
    uid,
    email,
    displayName: displayName || email.split('@')[0],
    photoURL: '',
    emailVerified: true,
    isAnonymous: false,
    tenantId: null,
    providerData: [{providerId: 'password', email}],
  };
}

function notify(): void {
  for (const listener of listeners) listener(currentUser);
}

export const auth = {
  get currentUser(): LocalUser | null {
    return currentUser;
  },
};

export function onAuthStateChanged(
  _auth: unknown,
  callback: AuthListener
): () => void {
  listeners.add(callback);
  callback(currentUser);
  return () => listeners.delete(callback);
}

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  });
}

export async function signInWithEmailAndPassword(
  _auth: unknown,
  email: string,
  password: string
): Promise<void> {
  const res = await post('/auth/login', {email, password});
  const body = (await res.json()) as {token?: string; uid?: string; email?: string; error?: string};
  if (!res.ok || !body.token || !body.uid) {
    throw new Error(body.error || 'Sign-in failed.');
  }
  setAuthToken(body.token);
  currentUser = makeUser(body.uid, body.email || email);
  notify();
}

export async function createUserWithEmailAndPassword(
  _auth: unknown,
  email: string,
  password: string,
  displayName?: string
): Promise<void> {
  const res = await post('/auth/register', {email, password, displayName});
  const body = (await res.json()) as {token?: string; uid?: string; email?: string; error?: string};
  if (!res.ok || !body.token || !body.uid) {
    throw new Error(body.error || 'Could not create account.');
  }
  setAuthToken(body.token);
  currentUser = makeUser(body.uid, body.email || email, displayName);
  notify();
}

export async function signOut(_auth?: unknown): Promise<void> {
  const token = getAuthToken();
  setAuthToken(null);
  currentUser = null;
  notify();
  if (token) {
    try {
      await fetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        headers: {Authorization: `Bearer ${token}`},
      });
    } catch {
      // token already cleared locally
    }
  }
}

// Restore the session from localStorage on app start.
export async function restoreSession(): Promise<void> {
  const token = getAuthToken();
  if (!token) return;
  try {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: {Authorization: `Bearer ${token}`},
    });
    if (!res.ok) {
      setAuthToken(null);
      return;
    }
    const body = (await res.json()) as {uid: string; email: string};
    currentUser = makeUser(body.uid, body.email);
    notify();
  } catch {
    // Server unreachable: stay signed out but keep the token for later.
  }
}
