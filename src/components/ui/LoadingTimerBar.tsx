"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { CheckCircle2, Clock3, Loader2 } from "lucide-react";
import {
  getLoadingSnapshot,
  getServerLoadingSnapshot,
  nowTimestampMs,
  subscribeLoadingState,
  type LoadingStageKey,
} from "@/lib/loadingTracker";
import { getMessages } from "@/shared/i18n";
import type { LocaleCode } from "@/shared/types";

export interface LoadingTimerBarProps {
  locale: LocaleCode;
  forceActive?: boolean;
  forceLabel?: string;
  forcePercent?: number;
  variant?: "light" | "dark";
  compact?: boolean;
  className?: string;
}

function resolveStageLabel(locale: LocaleCode, stageKey: LoadingStageKey, customLabel: string | null): string {
  if (customLabel) {
    return customLabel;
  }
  const t = getMessages(locale);
  switch (stageKey) {
    case "session":
      return t.stageVerifyingSession;
    case "workspace":
      return t.stageSyncingWorkspace;
    case "kpis":
      return t.stageCalculatingKpis;
    case "governance":
      return t.stageSavingGovernance;
    case "ingestion":
      return t.stageIngestingData;
    case "playbook":
      return t.stageRunningPlaybook;
    case "mail":
      return t.stageAuthenticatingMail;
    default:
      return t.loadingProcessActive;
  }
}

function formatDurationSeconds(ms: number): string {
  const sec = Math.max(0, ms) / 1000;
  return sec >= 10 ? `${sec.toFixed(1)}s` : `${sec.toFixed(2)}s`;
}

/**
 * Semantic <progress> Loading Timer Bar displaying real-time elapsed timer,
 * active API/stage telemetry, and brief completion pulse when operations finish.
 */
export function LoadingTimerBar({
  locale,
  forceActive = false,
  forceLabel,
  forcePercent,
  variant = "light",
  compact = false,
  className = "",
}: LoadingTimerBarProps) {
  const snapshot = useSyncExternalStore(
    subscribeLoadingState,
    getLoadingSnapshot,
    getServerLoadingSnapshot,
  );

  const [forcedStartedAtMs, setForcedStartedAtMs] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [showCompletedPill, setShowCompletedPill] = useState<boolean>(false);

  const isActive = forceActive || snapshot.isLoading;

  useEffect(() => {
    if (forceActive && !snapshot.isLoading && forcedStartedAtMs === null) {
      setForcedStartedAtMs(nowTimestampMs());
    } else if (!forceActive && forcedStartedAtMs !== null) {
      setForcedStartedAtMs(null);
    }
  }, [forceActive, snapshot.isLoading, forcedStartedAtMs]);

  useEffect(() => {
    if (!isActive) {
      setElapsedMs(0);
      return;
    }

    const origin = snapshot.startedAtMs ?? forcedStartedAtMs ?? nowTimestampMs();
    const tick = () => {
      setElapsedMs(Math.max(0, nowTimestampMs() - origin));
    };
    tick();
    const timer = window.setInterval(tick, 60);
    return () => window.clearInterval(timer);
  }, [isActive, snapshot.startedAtMs, forcedStartedAtMs]);

  useEffect(() => {
    if (snapshot.isLoading || snapshot.lastCompletedAtMs === null) {
      return;
    }
    setShowCompletedPill(true);
    const hideTimer = window.setTimeout(() => {
      setShowCompletedPill(false);
    }, 2600);
    return () => window.clearTimeout(hideTimer);
  }, [snapshot.isLoading, snapshot.lastCompletedAtMs]);

  if (!isActive && !showCompletedPill) {
    return null;
  }

  const t = getMessages(locale);
  const activeStageText = forceLabel
    ? forceLabel
    : resolveStageLabel(locale, snapshot.stageKey, snapshot.stageLabel);

  const effectivePercent =
    typeof forcePercent === "number"
      ? Math.max(0, Math.min(100, Math.round(forcePercent)))
      : isActive
        ? snapshot.progressPercent
        : 100;

  const isIndeterminate = isActive && effectivePercent <= 0;
  const elapsedFormatted = isActive
    ? formatDurationSeconds(elapsedMs)
    : formatDurationSeconds(snapshot.lastCompletedDurationMs ?? 0);

  const isDark = variant === "dark";
  const wrapperClass = isDark
    ? "border-[#e5b963]/30 bg-slate-900/90 text-slate-100"
    : "border-[var(--border-subtle)] bg-white/95 text-[var(--ink-primary)] shadow-sm";

  const mutedTextClass = isDark ? "text-slate-300" : "text-[var(--ink-muted)]";
  const progressClass = [
    "promax-progress",
    compact ? "promax-progress--compact" : "",
    isDark ? "promax-progress--dark" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-xl border px-3.5 py-2.5 backdrop-blur-md transition-all ${wrapperClass} ${className}`.trim()}
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex min-w-0 items-center gap-2 font-medium">
          {isActive ? (
            <Loader2
              className={`h-3.5 w-3.5 shrink-0 animate-spin ${isDark ? "text-[#e5b963]" : "text-[var(--accent-brass)]"}`}
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2
              className={`h-3.5 w-3.5 shrink-0 ${isDark ? "text-emerald-400" : "text-[var(--accent-emerald)]"}`}
              aria-hidden="true"
            />
          )}
          <span className="truncate">
            {isActive ? activeStageText : `${t.loadingProcessCompleted} · ${resolveStageLabel(locale, snapshot.lastCompletedStageKey ?? "generic", null)}`}
          </span>
        </div>

        <div className={`flex shrink-0 items-center gap-2 font-mono text-[11px] font-semibold ${mutedTextClass}`}>
          {isActive && !isIndeterminate ? <span>{effectivePercent}%</span> : null}
          <span className="inline-flex items-center gap-1 rounded-md border border-current/15 px-1.5 py-0.5">
            <Clock3 className="h-3 w-3" aria-hidden="true" />
            <span>{elapsedFormatted}</span>
          </span>
        </div>
      </div>

      <progress
        className={progressClass}
        max={100}
        value={isIndeterminate ? undefined : effectivePercent}
        aria-label={isActive ? activeStageText : t.loadingProcessCompleted}
      />
    </div>
  );
}
