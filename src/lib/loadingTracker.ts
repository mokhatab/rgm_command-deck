"use client";

export type LoadingStageKey =
  | "session"
  | "workspace"
  | "kpis"
  | "governance"
  | "ingestion"
  | "playbook"
  | "mail"
  | "generic";

export interface LoadingSnapshot {
  activeCount: number;
  isLoading: boolean;
  stageKey: LoadingStageKey;
  stageLabel: string | null;
  startedAtMs: number | null;
  progressPercent: number;
  lastCompletedDurationMs: number | null;
  lastCompletedStageKey: LoadingStageKey | null;
  lastCompletedAtMs: number | null;
  sequenceId: number;
}

interface ActiveProcessEntry {
  id: string;
  stageKey: LoadingStageKey;
  customLabel: string | null;
  startedAtMs: number;
  explicitPercent: number | null;
}

const SERVER_SNAPSHOT: LoadingSnapshot = Object.freeze({
  activeCount: 0,
  isLoading: false,
  stageKey: "generic",
  stageLabel: null,
  startedAtMs: null,
  progressPercent: 0,
  lastCompletedDurationMs: null,
  lastCompletedStageKey: null,
  lastCompletedAtMs: null,
  sequenceId: 0,
});

const activeEntries = new Map<string, ActiveProcessEntry>();
const listeners = new Set<() => void>();

let tokenCounter = 0;
let sequenceCounter = 0;
let batchStartedAtMs: number | null = null;
let currentSnapshot: LoadingSnapshot = SERVER_SNAPSHOT;
let lastCompletedDurationMs: number | null = null;
let lastCompletedStageKey: LoadingStageKey | null = null;
let lastCompletedAtMs: number | null = null;

export function nowTimestampMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function inferLoadingStageFromPath(path: string): LoadingStageKey {
  const normalized = path.toLowerCase();
  if (normalized.includes("/auth/") || normalized.includes("session")) {
    return "session";
  }
  if (normalized.includes("/mail") || normalized.includes("smtp") || normalized.includes("imap")) {
    return "mail";
  }
  if (normalized.includes("/evaluate") || normalized.includes("/simulation") || normalized.includes("/kpi")) {
    return "kpis";
  }
  if (normalized.includes("/playbook")) {
    return "playbook";
  }
  if (normalized.includes("/import") || normalized.includes("/webhook") || normalized.includes("/ingest")) {
    return "ingestion";
  }
  if (
    normalized.includes("/roles") ||
    normalized.includes("/members") ||
    normalized.includes("/governance") ||
    normalized.includes("/policy") ||
    normalized.includes("/properties")
  ) {
    return "governance";
  }
  if (normalized.includes("/workspace") || normalized.includes("/bootstrap")) {
    return "workspace";
  }
  return "generic";
}

function computeAggregateSnapshot(): LoadingSnapshot {
  const entries = Array.from(activeEntries.values());
  if (entries.length === 0) {
    batchStartedAtMs = null;
    return {
      activeCount: 0,
      isLoading: false,
      stageKey: lastCompletedStageKey ?? "generic",
      stageLabel: null,
      startedAtMs: null,
      progressPercent: lastCompletedDurationMs !== null ? 100 : 0,
      lastCompletedDurationMs,
      lastCompletedStageKey,
      lastCompletedAtMs,
      sequenceId: sequenceCounter,
    };
  }

  const latest = entries[entries.length - 1]!;
  if (batchStartedAtMs === null) {
    batchStartedAtMs = entries[0]!.startedAtMs;
  }

  const explicitPercents = entries
    .map((entry) => entry.explicitPercent)
    .filter((value): value is number => value !== null);

  const computedPercent =
    explicitPercents.length > 0
      ? Math.max(12, Math.min(96, Math.round(explicitPercents.reduce((sum, v) => sum + v, 0) / explicitPercents.length)))
      : Math.min(88, 24 + (entries.length - 1) * 14);

  return {
    activeCount: entries.length,
    isLoading: true,
    stageKey: latest.stageKey,
    stageLabel: latest.customLabel,
    startedAtMs: batchStartedAtMs,
    progressPercent: computedPercent,
    lastCompletedDurationMs,
    lastCompletedStageKey,
    lastCompletedAtMs,
    sequenceId: sequenceCounter,
  };
}

function emitChange(): void {
  sequenceCounter += 1;
  currentSnapshot = computeAggregateSnapshot();
  for (const listener of listeners) {
    listener();
  }
}

export function beginLoadingProcess(stageKey: LoadingStageKey = "generic", customLabel?: string): string {
  tokenCounter += 1;
  const id = `proc_${tokenCounter}`;
  const now = nowTimestampMs();
  if (activeEntries.size === 0) {
    batchStartedAtMs = now;
  }
  activeEntries.set(id, {
    id,
    stageKey,
    customLabel: customLabel?.trim() ? customLabel.trim() : null,
    startedAtMs: now,
    explicitPercent: null,
  });
  emitChange();
  return id;
}

export function updateLoadingProcess(token: string, progressPercent: number, customLabel?: string): void {
  const existing = activeEntries.get(token);
  if (!existing) {
    return;
  }
  const bounded = Math.max(0, Math.min(100, Math.round(progressPercent)));
  activeEntries.set(token, {
    ...existing,
    explicitPercent: bounded,
    customLabel: customLabel !== undefined ? (customLabel.trim() || null) : existing.customLabel,
  });
  emitChange();
}

export function endLoadingProcess(token: string): void {
  const existing = activeEntries.get(token);
  if (!existing) {
    return;
  }
  const now = nowTimestampMs();
  const batchStart = batchStartedAtMs ?? existing.startedAtMs;
  activeEntries.delete(token);

  if (activeEntries.size === 0) {
    lastCompletedDurationMs = Math.max(12, Math.round(now - batchStart));
    lastCompletedStageKey = existing.stageKey;
    lastCompletedAtMs = now;
  }
  emitChange();
}

export async function trackLoadingProcess<T>(
  operation: (update: (progressPercent: number, customLabel?: string) => void) => Promise<T>,
  stageKey: LoadingStageKey = "generic",
  customLabel?: string,
): Promise<T> {
  const token = beginLoadingProcess(stageKey, customLabel);
  try {
    return await operation((pct, label) => updateLoadingProcess(token, pct, label));
  } finally {
    endLoadingProcess(token);
  }
}

export function subscribeLoadingState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLoadingSnapshot(): LoadingSnapshot {
  return currentSnapshot;
}

export function getServerLoadingSnapshot(): LoadingSnapshot {
  return SERVER_SNAPSHOT;
}
