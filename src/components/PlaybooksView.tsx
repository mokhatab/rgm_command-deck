'use client';

import { Play, RefreshCw, ShieldCheck, Workflow } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getMessages } from '@/shared/i18n';
import type {
  LocaleCode,
  MarketPlaybook,
  Property,
  RatePlan,
  WorkflowRun,
  WorkflowStepLog,
} from '@/shared/types';
import { StatusBadge } from './ui/StatusBadge';

interface PlaybooksViewProps {
  locale: LocaleCode;
  properties: Property[];
  playbooks: MarketPlaybook[];
  ratePlans: RatePlan[];
  workflowRuns: WorkflowRun[];
  workflowStepLogs: WorkflowStepLog[];
  onLaunchPlaybook: (
    playbookId: string,
    body: { propertyId: string; payload: Record<string, unknown> }
  ) => Promise<void>;
  onRunCutoffSweep: () => Promise<{ releasedPlans: string[]; expiredRestrictions: string[] }>;
}

export function PlaybooksView({
  locale,
  properties,
  playbooks,
  ratePlans,
  workflowRuns,
  workflowStepLogs,
  onLaunchPlaybook,
  onRunCutoffSweep,
}: PlaybooksViewProps) {
  const t = getMessages(locale);
  const [selectedPropId, setSelectedPropId] = useState(properties[0]?.id || '');
  const [acqBps, setAcqBps] = useState(1150);
  const [minStay, setMinStay] = useState(14);
  const [fbSpendMinor, setFbSpendMinor] = useState(4_800_000);
  const [nonPublicFlag, setNonPublicFlag] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sweepMsg, setSweepMsg] = useState<string | null>(null);

  useEffect(() => {
    const first = properties[0];
    if (first && !properties.some((p) => p.id === selectedPropId)) {
      setSelectedPropId(first.id);
    }
  }, [properties, selectedPropId]);

  const targetPropId = selectedPropId || properties[0]?.id || '';

  const handleLaunch = async (pb: MarketPlaybook) => {
    if (!targetPropId) return;
    setBusyId(pb.id);
    setSweepMsg(null);
    try {
      await onLaunchPlaybook(pb.id, {
        propertyId: targetPropId,
        payload: {
          projectedAcqCostBps: acqBps,
          minStay,
          fbSpendMinor,
          nonPublicFlag,
          commercialIdOrDomain: 'orascom-ind.com',
        },
      });
    } catch (err) {
      setSweepMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleSweep = async () => {
    setBusyId('sweep');
    try {
      const res = await onRunCutoffSweep();
      setSweepMsg(
        locale === 'ar'
          ? `تحرير تلقائي: ${res.releasedPlans.length} خطة، وانتهاء تقييد: ${res.expiredRestrictions.length} قناة.`
          : `Cutoff Sweep: released ${res.releasedPlans.length} allotment plan(s) [${res.releasedPlans.join(', ') || 'none'}], expired ${res.expiredRestrictions.length} channel restriction(s).`
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-ledger)] pb-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]">
              <Workflow className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-[var(--ink-primary)]">{t.playbooksTitle}</h1>
              <p className="text-xs text-[var(--ink-muted)]">{t.playbooksSubtitle}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={busyId === 'sweep'}
            onClick={handleSweep}
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-white px-3.5 py-2 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busyId === 'sweep' ? 'animate-spin' : ''}`} />
            {t.runCutoffSweep}
          </button>
        </div>

        {sweepMsg ? (
          <div role="status" className="mt-4 rounded-lg border border-emerald-200 bg-[var(--accent-emerald-soft)] px-4 py-2.5 text-sm text-[var(--accent-emerald)]">
            {sweepMsg}
          </div>
        ) : null}

        <div className="mt-4 grid gap-3 rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-subtle)] p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="pb-prop" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.activeProperty}
            </label>
            <select
              id="pb-prop"
              value={targetPropId}
              onChange={(e) => setSelectedPropId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-sm"
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {locale === 'ar' ? p.nameAr : p.nameEn}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="pb-acq" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.projectedAcqBpsLabel}
            </label>
            <input
              id="pb-acq"
              type="number"
              value={acqBps}
              onChange={(e) => setAcqBps(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-mono-num text-sm"
            />
          </div>
          <div>
            <label htmlFor="pb-minstay" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.longStayMinStayLabel}
            </label>
            <input
              id="pb-minstay"
              type="number"
              value={minStay}
              onChange={(e) => setMinStay(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-mono-num text-sm"
            />
          </div>
          <div>
            <label htmlFor="pb-fb" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.weddingFbMinorLabel}
            </label>
            <input
              id="pb-fb"
              type="number"
              value={fbSpendMinor}
              onChange={(e) => setFbSpendMinor(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-mono-num text-sm"
            />
          </div>
          <div className="flex items-end pb-1.5">
            <label className="inline-flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={nonPublicFlag}
                onChange={(e) => setNonPublicFlag(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent-brass)]"
              />
              {t.b2bNonPublicLabel}
            </label>
          </div>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {playbooks.map((pb) => (
            <article
              key={pb.id}
              className="flex flex-col justify-between rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-num text-[11px] font-bold text-[var(--accent-brass)]">
                    {pb.playbookKey}
                  </span>
                  <StatusBadge tone="emerald">
                    <ShieldCheck className="h-3 w-3" />
                    {t.guardrailActive}
                  </StatusBadge>
                </div>
                <h2 className="mt-1.5 text-base font-bold text-[var(--ink-primary)]">
                  {locale === 'ar' ? pb.nameAr : pb.nameEn}
                </h2>
                <p className="mt-2 text-xs text-[var(--ink-secondary)]">
                  <strong className="font-semibold text-[var(--ink-primary)]">{t.triggerLabel} </strong>
                  {locale === 'ar' ? pb.triggerConditionAr : pb.triggerConditionEn}
                </p>
                <p className="mt-1.5 rounded border border-[var(--border-ledger)] bg-white p-2 text-xs text-[var(--ink-secondary)]">
                  <strong className="font-semibold text-[var(--accent-brass)]">{t.guardrailLabel} </strong>
                  {locale === 'ar' ? pb.guardrailAr : pb.guardrailEn}
                </p>
              </div>
              <button
                type="button"
                disabled={busyId === pb.id || !targetPropId}
                onClick={() => handleLaunch(pb)}
                className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--ink-primary)] px-3 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {busyId === pb.id ? '…' : t.launchPlaybook}
              </button>
            </article>
          ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5 lg:col-span-5">
          <h2 className="text-base font-bold text-[var(--ink-primary)]">{t.cutoffPanelTitle}</h2>
          <div className="mt-3 space-y-2.5">
            {ratePlans
              .filter((r) => r.isSpecialRate)
              .map((rp) => {
                const unsold = Math.max(0, rp.fences.allotmentCap - rp.fences.roomsSold);
                return (
                  <div
                    key={rp.id}
                    className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono-num font-bold">{rp.code}</span>
                      <span className="rounded border border-[var(--border-ledger)] bg-white px-2 py-0.5 font-mono-num font-semibold">
                        {rp.status}
                      </span>
                    </div>
                    <div className="mt-1 font-medium">{locale === 'ar' ? rp.nameAr : rp.nameEn}</div>
                    <div className="mt-1.5 flex justify-between font-mono-num text-[var(--ink-muted)]">
                      <span>
                        Sold {rp.fences.roomsSold}/{rp.fences.allotmentCap} ({unsold} unsold)
                      </span>
                      <span>
                        Cutoff: {rp.fences.cutoffReleaseDays}d before {rp.fences.validTo}
                      </span>
                    </div>
                  </div>
                );
              })}
          </div>
        </section>

        <section className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5 lg:col-span-7">
          <h2 className="text-base font-bold text-[var(--ink-primary)]">{t.runsPanelTitle}</h2>
          <div className="mt-3 space-y-3">
            {workflowRuns.length === 0 ? (
              <p className="text-sm text-[var(--ink-muted)]">{t.noRunsYet}</p>
            ) : (
              workflowRuns.slice(0, 8).map((run) => {
                const steps = workflowStepLogs.filter((s) => s.runId === run.id);
                return (
                  <div key={run.id} className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono-num font-bold">{run.playbookKey}</span>
                      <div className="flex items-center gap-2">
                        <span className="rounded border border-[var(--border-ledger)] bg-white px-2 py-0.5 font-mono-num">
                          Outbox: {run.outboxStatus}
                        </span>
                        <StatusBadge tone={run.state === 'COMPLETED' ? 'emerald' : 'amber'}>
                          {run.state}
                        </StatusBadge>
                      </div>
                    </div>
                    <ol className="mt-2 space-y-1 text-xs text-[var(--ink-secondary)]">
                      {steps.map((st) => (
                        <li key={st.id} className="flex items-start gap-2">
                          <span className="font-mono-num font-semibold text-[var(--ink-muted)]">
                            #{st.stepIndex}
                          </span>
                          <span>{locale === 'ar' ? st.detailAr : st.detailEn}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
