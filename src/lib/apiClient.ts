'use client';

import { auth } from './firebaseClient';

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    tenantId?: string;
    skipAuth?: boolean;
    extraHeaders?: Record<string, string>;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.extraHeaders || {}),
  };

  if (options.tenantId) {
    headers['x-tenant-id'] = options.tenantId;
  }

  if (!options.skipAuth) {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Authentication required');
    }
    const idToken = await user.getIdToken();
    headers.Authorization = `Bearer ${idToken}`;
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg =
      typeof data?.message === 'string'
        ? `${data.error || res.status}: ${data.message}`
        : data?.error || `HTTP ${res.status}`;
    const err = new Error(errMsg) as Error & { status?: number; code?: string; payload?: unknown };
    err.status = res.status;
    err.code = data?.error;
    err.payload = data;
    throw err;
  }
  return data as T;
}
