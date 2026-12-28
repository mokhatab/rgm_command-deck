'use client';

import { auth } from './firebaseClient';
import {
  inferLoadingStageFromPath,
  trackLoadingProcess,
  type LoadingStageKey,
} from './loadingTracker';

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  tenantId?: string;
  skipAuth?: boolean;
  extraHeaders?: Record<string, string>;
  loadingStage?: LoadingStageKey;
  loadingLabel?: string;
  trackLoading?: boolean;
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const execute = async (update?: (pct: number, label?: string) => void): Promise<T> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.extraHeaders || {}),
    };

    if (options.tenantId) {
      headers['x-tenant-id'] = options.tenantId;
    }

    update?.(22);

    if (!options.skipAuth) {
      const user = auth.currentUser;
      if (!user) {
        throw new Error('Authentication required');
      }
      const idToken = await user.getIdToken();
      headers.Authorization = `Bearer ${idToken}`;
    }

    update?.(48);

    const res = await fetch(path, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    update?.(82);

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

    update?.(96);
    return data as T;
  };

  if (options.trackLoading === false) {
    return execute();
  }

  const stageKey = options.loadingStage ?? inferLoadingStageFromPath(path);
  return trackLoadingProcess(execute, stageKey, options.loadingLabel);
}
