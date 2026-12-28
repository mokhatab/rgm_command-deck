'use client';

import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { getMessages } from '@/shared/i18n';
import { convertCurrencyMinor, formatBpsPercent, formatMinorCurrency } from '@/shared/money';
import type {
  Channel,
  ChannelRestrictionRequest,
  ConflictCase,
  CurrencyCode,
  FxRate,
  LocaleCode,
  Pipeline,
  Property,
  RoleCode,
} from '@/shared/types';
import { EnrollMfaDialog, RgmMfaDecisionDialog } from './MfaModals';
import { StatusBadge } from './ui/StatusBadge';

interface ConflictsRgmViewProps {
  locale: LocaleCode;
  tenantId: string;
  reportingCurrency: CurrencyCode;
  activeRole: RoleCode;
  mfaEnrolled: boolean;
  properties: Property[];
  channels: Channel[];
  pipelines: Pipeline[];
  fxRates: FxRate[];
  conflicts: ConflictCase[];
  restrictionRequests: ChannelRestrictionRequest[];
  onRefresh: () => Promise<void>;
  onSubmitRestriction: (payload: Record<string, unknown>) => Promise<void>;
  onDecideRestriction: (
    requestId: string,
    payload: { decision: 'APPROVED' | 'REJECTED'; decisionNote: string; expiresAt?: string; totpCode: string }
  ) => Promise<void>;
  onOverrideConflict: (
    conflictId: string,
    payload: { decision: 'APPROVED_OVERRIDE' | 'REJECTED'; reasonNote: string; totpCode: string }
  ) => Promise<void>;
}

export function ConflictsRgmView({
  locale,
  tenantId,
  reportingCurrency,
  activeRole,
  mfaEnrolled,
  properties,
  channels,
  pipelines,
  fxRates,
  conflicts,
  restrictionRequests,
  onRefresh,
  onSubmitRestriction,
  onDecideRestriction,
  onOverrideConflict,
}: ConflictsRgmViewProps) {
  const t = getMessages(locale);

  const [enrollOpen, setEnrollOpen] = useState(false);
  const [decisionModal, setDecisionModal] = useState<{
    kind: 'RESTRICTION' | 'CONFLICT';
    id: string;
    approve: boolean;
    title: string;
    subtitle: string;
    defaultExpiryIso?: string;
  } | null>(null);

  const [channelId, setChannelId] = useState(channels[0]?.id || '');
  const [action, setAction] = useState<'PAUSE' | 'CAP' | 'BAR'>('CAP');
  const [reasonCode, setReasonCode] = useState('PEAK_DISPLACEMENT_PROTECT');
  const [reasonNote, setReasonNote] = useState('');
  const [projectedDeltaMajor, setProjectedDeltaMajor] = useState('4200.00');
  const [expiresAt, setExpiresAt] = useState(new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 16));
  const [formBusy, setFormBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const first = channels[0];
    if (first && !channels.some((c) => c.id === channelId)) {
      setChannelId(first.id);
    }
  }, [channels, channelId]);

  const handleRestrictionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    const ch = channels.find((c) => c.id === (channelId || channels[0]?.id));
    if (!ch) return;
    const prop = properties.find((p) => p.id === ch.propertyId);
    setFormBusy(true);
    try {
      await onSubmitRestriction({
        propertyId: ch.propertyId,
        channelId: ch.id,
        action,
        reasonCode,
        reasonNote,
        currency: prop?.baseCurrency || 'EGP',
        projectedProfitDeltaMajor: projectedDeltaMajor,
        expiresAt: new Date(expiresAt).toISOString(),
      });
      setReasonNote('');
      setBanner({ kind: 'ok', text: t.restrictionSubmittedMsg });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setFormBusy(false);
    }
  };

  const triggerRestrictionDecision = async (req: ChannelRestrictionRequest, approve: boolean) => {
    setBanner(null);
    if (activeRole !== 'REGIONAL_GM') {
      try {
        await onDecideRestriction(req.id, {
          decision: approve ? 'APPROVED' : 'REJECTED',
          decisionNote: 'Unauthorized non-RGM attempt test',
          totpCode: '000000',
        });
      } catch (err) {
        setBanner({
          kind: 'err',
          text: err instanceof Error ? err.message : '403 Forbidden: REGIONAL_GM required',
        });
      }
      return;
    }

    if (!mfaEnrolled) {
      setEnrollOpen(true);
      return;
    }

    setDecisionModal({
      kind: 'RESTRICTION',
      id: req.id,
      approve,
      title: approve ? t.approveWithMfa : t.rejectWithMfa,
      subtitle: `${req.action} • ${req.reasonCode}`,
      defaultExpiryIso: req.expiresAt,
    });
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]">
              <ShieldAlert className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-[var(--ink-primary)]">{t.rgmInboxTitle}</h1>
              <p className="mt-0.5 text-sm text-[var(--ink-muted)]">{t.rgmOnlyNotice}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={activeRole === 'REGIONAL_GM' ? 'emerald' : 'amber'}>
              <Lock className="h-3.5 w-3.5" />
              {t.activeRole}: {activeRole}
            </StatusBadge>
            <button
              type="button"
              onClick={() => setEnrollOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                mfaEnrolled
                  ? 'border-emerald-300 bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                  : 'border-[var(--accent-brass)] bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              {mfaEnrolled ? t.mfaEnrolledBadge : t.enrollMfaBtn}
            </button>
          </div>
        </div>

        {banner ? (
          <div
            role="alert"
            className={`mt-4 rounded-lg border px-4 py-3 text-sm font-medium ${
              banner.kind === 'ok'
                ? 'border-emerald-200 bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                : 'border-red-200 bg-[var(--accent-crimson-soft)] text-[var(--accent-crimson)]'
            }`}
          >
            {banner.text}
          </div>
        ) : null}

        <div className="mt-5 grid gap-3 lg:grid-cols-2">
          {restrictionRequests.map((req) => {
            const ch = channels.find((c) => c.id === req.channelId);
            const prop = properties.find((p) => p.id === req.propertyId);
            const deltaConverted = convertCurrencyMinor(
              req.projectedProfitDeltaMinor,
              req.currency,
              reportingCurrency,
              fxRates
            ).convertedMinor;
            return (
              <article
                key={req.id}
                className="flex flex-col justify-between rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-num text-xs font-bold uppercase tracking-wider text-[var(--accent-brass)]">
                      {req.action} • {ch?.code || req.channelId}
                    </span>
                    <StatusBadge
                      tone={
                        req.status === 'PENDING_RGM'
                          ? 'amber'
                          : req.status === 'APPROVED'
                            ? 'emerald'
                            : 'crimson'
                      }
                    >
                      {req.status}
                    </StatusBadge>
                  </div>
                  <h2 className="mt-1.5 text-base font-semibold text-[var(--ink-primary)]">
                    {prop ? (locale === 'ar' ? prop.nameAr : prop.nameEn) : req.propertyId} —{' '}
                    {ch ? (locale === 'ar' ? ch.nameAr : ch.nameEn) : req.channelId}
                  </h2>
                  <p className="mt-1 text-sm text-[var(--ink-secondary)]">{req.reasonNote}</p>
                  <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[var(--border-ledger)] pt-2.5 text-xs">
                    <div>
                      <span className="text-[var(--ink-muted)]">{t.projectedProfitDeltaLabel} </span>
                      <span className="font-mono-num font-bold text-[var(--accent-emerald)]">
                        {formatMinorCurrency(deltaConverted, reportingCurrency, locale)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--ink-muted)]">{t.requestedByLabel} </span>
                      <span className="font-mono-num font-semibold">{req.requestedByRole}</span>
                    </div>
                    <div className="col-span-2 text-[var(--ink-muted)]">
                      {t.autoExpiryLabel}{' '}
                      <span className="font-mono-num">{req.expiresAt.slice(0, 16).replace('T', ' ')}</span>
                    </div>
                  </div>
                </div>

                {req.status === 'PENDING_RGM' ? (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => triggerRestrictionDecision(req, true)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-emerald)] px-3 py-2 text-xs font-semibold text-white hover:opacity-95"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      {t.approveWithMfa}
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerRestrictionDecision(req, false)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-crimson)] px-3 py-2 text-xs font-semibold text-white hover:opacity-95"
                    >
                      <XCircle className="h-4 w-4" />
                      {t.rejectWithMfa}
                    </button>
                  </div>
                ) : (
                  <div className="mt-3 rounded bg-white px-3 py-2 text-xs text-[var(--ink-muted)]">
                    {req.decisionNote} {req.mfaVerifiedAt ? '• MFA Verified' : ''}
                  </div>
                )}
              </article>
            );
          })}
        </div>

        <form
          onSubmit={handleRestrictionSubmit}
          className="mt-6 rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-subtle)] p-4"
        >
          <h2 className="text-sm font-bold text-[var(--ink-primary)]">{t.submitRestrictionBtn}</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="req-channel" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.colChannel}
              </label>
              <select
                id="req-channel"
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
              >
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.code} — {locale === 'ar' ? ch.nameAr : ch.nameEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="req-action" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.actionLabel}
              </label>
              <select
                id="req-action"
                value={action}
                onChange={(e) => setAction(e.target.value as 'PAUSE' | 'CAP' | 'BAR')}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
              >
                <option value="CAP">CAP</option>
                <option value="PAUSE">PAUSE</option>
                <option value="BAR">BAR</option>
              </select>
            </div>
            <div>
              <label htmlFor="req-delta" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.projectedProfitDeltaLabel}
              </label>
              <input
                id="req-delta"
                type="text"
                value={projectedDeltaMajor}
                onChange={(e) => setProjectedDeltaMajor(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
              />
            </div>
            <div>
              <label htmlFor="req-expiry" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.autoExpiryLabel}
              </label>
              <input
                id="req-expiry"
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
              />
            </div>
            <div>
              <label htmlFor="req-reason-code" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.reasonCodeLabel}
              </label>
              <input
                id="req-reason-code"
                type="text"
                required
                value={reasonCode}
                onChange={(e) => setReasonCode(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="req-reason-note" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.commercialRationaleLabel}
              </label>
              <input
                id="req-reason-note"
                type="text"
                required
                minLength={5}
                value={reasonNote}
                onChange={(e) => setReasonNote(e.target.value)}
                placeholder={
                  locale === 'ar' ? 'لماذا يجب تقييد القناة مؤقتاً؟' : 'Why restrict this channel temporarily?'
                }
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={formBusy || channels.length === 0}
                className="w-full rounded-lg bg-[var(--ink-primary)] px-4 py-2 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
              >
                {formBusy ? '…' : t.submitRestrictionBtn}
              </button>
            </div>
          </div>
        </form>
      </section>

      <section className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
        <h2 className="text-lg font-bold text-[var(--ink-primary)]">{t.conflictQueueTitle}</h2>
        <div className="mt-4 space-y-3">
          {conflicts.map((conf) => {
            const prop = properties.find((p) => p.id === conf.propertyId);
            const pPip = pipelines.find((p) => p.id === conf.proposedPipelineId);
            const cPip = pipelines.find((p) => p.id === conf.competingPipelineId);
            const deltaConv = convertCurrencyMinor(
              conf.mathSnapshot.profitDeltaMinor,
              conf.currency,
              reportingCurrency,
              fxRates
            ).convertedMinor;
            const proposedNetConv = convertCurrencyMinor(
              conf.mathSnapshot.proposed.netContributionMinor,
              conf.currency,
              reportingCurrency,
              fxRates
            ).convertedMinor;

            return (
              <article
                key={conf.id}
                className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono-num text-xs text-[var(--ink-muted)]">{conf.id}</span>
                    <h3 className="text-base font-semibold text-[var(--ink-primary)]">
                      {prop ? (locale === 'ar' ? prop.nameAr : prop.nameEn) : conf.propertyId} —{' '}
                      {pPip ? (locale === 'ar' ? pPip.nameAr : pPip.nameEn) : conf.proposedPipelineId} vs{' '}
                      {cPip ? (locale === 'ar' ? cPip.nameAr : cPip.nameEn) : conf.competingPipelineId}
                    </h3>
                  </div>
                  <StatusBadge tone={conf.status === 'APPROVED_OVERRIDE' ? 'emerald' : 'crimson'}>
                    {conf.status === 'APPROVED_OVERRIDE' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    )}
                    {conf.status}
                  </StatusBadge>
                </div>

                <div className="mt-3 grid gap-3 sm:grid-cols-4 text-xs">
                  <div className="rounded border border-[var(--border-ledger)] bg-white p-2.5">
                    <div className="text-[var(--ink-muted)]">{t.barDiscountLabel}</div>
                    <div className="font-mono-num text-sm font-bold">
                      {formatBpsPercent(conf.mathSnapshot.barDiscountBps)}
                    </div>
                  </div>
                  <div className="rounded border border-[var(--border-ledger)] bg-white p-2.5">
                    <div className="text-[var(--ink-muted)]">{t.proposedNetLabel}</div>
                    <div className="font-mono-num text-sm font-bold">
                      {formatMinorCurrency(proposedNetConv, reportingCurrency, locale)}
                    </div>
                  </div>
                  <div className="rounded border border-[var(--border-ledger)] bg-white p-2.5">
                    <div className="text-[var(--ink-muted)]">{t.displacementDeltaLabel}</div>
                    <div className="font-mono-num text-sm font-bold text-[var(--accent-crimson)]">
                      {formatMinorCurrency(deltaConv, reportingCurrency, locale)}
                    </div>
                  </div>
                  <div className="rounded border border-[var(--border-ledger)] bg-white p-2.5">
                    <div className="text-[var(--ink-muted)]">{t.stayScopeLabel}</div>
                    <div className="font-mono-num text-sm font-bold">
                      {conf.mathSnapshot.rooms} rm × {conf.mathSnapshot.nights} nt
                    </div>
                  </div>
                </div>

                {conf.fenceViolations.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {conf.fenceViolations.map((v) => (
                      <span
                        key={v}
                        className="rounded border border-red-200 bg-[var(--accent-crimson-soft)] px-2 py-0.5 text-xs font-medium text-[var(--accent-crimson)]"
                      >
                        {t.fenceLabels[v] || v}
                      </span>
                    ))}
                  </div>
                ) : null}

                {(conf.status === 'OPEN' || conf.status === 'BLOCKED_PROFIT') && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (activeRole !== 'REGIONAL_GM') {
                          setBanner({
                            kind: 'err',
                            text: '403 Forbidden: Only REGIONAL_GM with MFA can override special-rate conflicts.',
                          });
                          return;
                        }
                        if (!mfaEnrolled) {
                          setEnrollOpen(true);
                          return;
                        }
                        setDecisionModal({
                          kind: 'CONFLICT',
                          id: conf.id,
                          approve: true,
                          title: t.overrideApproveBtn,
                          subtitle: conf.id,
                        });
                      }}
                      className="rounded-lg bg-[var(--ink-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95"
                    >
                      {t.overrideApproveBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeRole !== 'REGIONAL_GM') {
                          setBanner({
                            kind: 'err',
                            text: '403 Forbidden: Only REGIONAL_GM with MFA can reject special-rate conflicts.',
                          });
                          return;
                        }
                        if (!mfaEnrolled) {
                          setEnrollOpen(true);
                          return;
                        }
                        setDecisionModal({
                          kind: 'CONFLICT',
                          id: conf.id,
                          approve: false,
                          title: t.overrideRejectBtn,
                          subtitle: conf.id,
                        });
                      }}
                      className="rounded-lg border border-[var(--border-strong)] bg-white px-3.5 py-2 text-xs font-semibold text-[var(--accent-crimson)] hover:bg-[var(--accent-crimson-soft)]"
                    >
                      {t.overrideRejectBtn}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <EnrollMfaDialog
        open={enrollOpen}
        tenantId={tenantId}
        locale={locale}
        onClose={() => setEnrollOpen(false)}
        onVerified={() => {
          onRefresh().catch(console.error);
        }}
      />

      {decisionModal ? (
        <RgmMfaDecisionDialog
          open={Boolean(decisionModal)}
          locale={locale}
          title={decisionModal.title}
          subtitle={decisionModal.subtitle}
          decisionLabel={decisionModal.approve ? t.approveWithMfa : t.rejectWithMfa}
          isApprove={decisionModal.approve}
          defaultExpiryIso={decisionModal.defaultExpiryIso}
          onClose={() => setDecisionModal(null)}
          onSubmit={async ({ note, totpCode, expiresAt: nextExp }) => {
            if (decisionModal.kind === 'RESTRICTION') {
              await onDecideRestriction(decisionModal.id, {
                decision: decisionModal.approve ? 'APPROVED' : 'REJECTED',
                decisionNote: note,
                expiresAt: nextExp,
                totpCode,
              });
            } else {
              await onOverrideConflict(decisionModal.id, {
                decision: decisionModal.approve ? 'APPROVED_OVERRIDE' : 'REJECTED',
                reasonNote: note,
                totpCode,
              });
            }
          }}
        />
      ) : null}
    </div>
  );
}
