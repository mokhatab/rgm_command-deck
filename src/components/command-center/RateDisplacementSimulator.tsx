'use client';

import { AlertTriangle, ArrowDownRight, ArrowUpRight, Calculator, CheckCircle2 } from 'lucide-react';
import { getMessages } from '@/shared/i18n';
import type { evaluateSpecialRate } from '@/shared/engine';
import { formatMinorCurrency } from '@/shared/money';
import type { LocaleCode, Pipeline, Property } from '@/shared/types';
import { LoadingTimerBar } from '../ui/LoadingTimerBar';
import { StatusBadge } from '../ui/StatusBadge';

type LiveEvaluationResult = ReturnType<typeof evaluateSpecialRate> | null;

export interface RateDisplacementSimulatorProps {
  locale: LocaleCode;
  activeProperty: Property;
  pipelines: [Pipeline, Pipeline, ...Pipeline[]];
  isAuthenticated: boolean;
  proposedPipelineId: string;
  competingPipelineId: string;
  barMajor: string;
  proposedRateMajor: string;
  rooms: number;
  nights: number;
  fbRevMajor: string;
  campaignCostMajor: string;
  minStayFence: number;
  allotmentCap: number;
  cutoffReleaseDays: number;
  nonPublicFlag: boolean;
  busy: boolean;
  submitError: string | null;
  submitNotice: string | null;
  liveEval: LiveEvaluationResult;
  onChangeProposedPipelineId: (value: string) => void;
  onChangeCompetingPipelineId: (value: string) => void;
  onChangeBarMajor: (value: string) => void;
  onChangeProposedRateMajor: (value: string) => void;
  onChangeRooms: (value: number) => void;
  onChangeNights: (value: number) => void;
  onChangeFbRevMajor: (value: string) => void;
  onChangeCampaignCostMajor: (value: string) => void;
  onChangeMinStayFence: (value: number) => void;
  onChangeAllotmentCap: (value: number) => void;
  onChangeCutoffReleaseDays: (value: number) => void;
  onChangeNonPublicFlag: (value: boolean) => void;
  onSubmit: (e: React.FormEvent) => Promise<void>;
}

export function RateDisplacementSimulator({
  locale,
  activeProperty,
  pipelines,
  isAuthenticated,
  proposedPipelineId,
  competingPipelineId,
  barMajor,
  proposedRateMajor,
  rooms,
  nights,
  fbRevMajor,
  campaignCostMajor,
  minStayFence,
  allotmentCap,
  cutoffReleaseDays,
  nonPublicFlag,
  busy,
  submitError,
  submitNotice,
  liveEval,
  onChangeProposedPipelineId,
  onChangeCompetingPipelineId,
  onChangeBarMajor,
  onChangeProposedRateMajor,
  onChangeRooms,
  onChangeNights,
  onChangeFbRevMajor,
  onChangeCampaignCostMajor,
  onChangeMinStayFence,
  onChangeAllotmentCap,
  onChangeCutoffReleaseDays,
  onChangeNonPublicFlag,
  onSubmit,
}: RateDisplacementSimulatorProps) {
  const t = getMessages(locale);

  return (
    <section
      aria-labelledby="sim-heading"
      className="promax-card rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-ledger)] pb-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]">
            <Calculator className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 id="sim-heading" className="text-lg font-bold text-[var(--ink-primary)]">
              {t.simulatorTitle}
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">{t.simulatorSubtitle}</p>
          </div>
        </div>
        <p className="rounded bg-[var(--bg-subtle)] px-2.5 py-1 font-mono-num text-[11px] text-[var(--ink-secondary)]">
          {t.formulaLabel}
        </p>
      </div>

      <form onSubmit={onSubmit} className="mt-4 grid gap-6 lg:grid-cols-12">
        <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
          <div>
            <label htmlFor="sim-proposed-pipeline" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {locale === 'ar' ? 'مسار السعر الخاص المقترح' : 'Proposed Special-Rate Pipeline'}
            </label>
            <select
              id="sim-proposed-pipeline"
              value={proposedPipelineId}
              onChange={(e) => onChangeProposedPipelineId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
            >
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>
                  {locale === 'ar' ? p.nameAr : p.nameEn} ({p.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sim-competing-pipeline" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {locale === 'ar' ? 'المسار المنافس (المرجع الأساسي)' : 'Competing Pipeline (Displacement Baseline)'}
            </label>
            <select
              id="sim-competing-pipeline"
              value={competingPipelineId}
              onChange={(e) => onChangeCompetingPipelineId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
            >
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>
                  {locale === 'ar' ? p.nameAr : p.nameEn} ({p.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sim-bar-rate" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {locale === 'ar'
                ? `السعر الأساسي BAR (${activeProperty.baseCurrency})`
                : `Best Available Rate (${activeProperty.baseCurrency})`}
            </label>
            <input
              id="sim-bar-rate"
              type="text"
              inputMode="decimal"
              value={barMajor}
              onChange={(e) => onChangeBarMajor(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
            />
          </div>

          <div>
            <label htmlFor="sim-proposed-rate" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {locale === 'ar'
                ? `السعر الخاص المقترح (${activeProperty.baseCurrency})`
                : `Proposed Special Rate (${activeProperty.baseCurrency})`}
            </label>
            <input
              id="sim-proposed-rate"
              type="text"
              inputMode="decimal"
              value={proposedRateMajor}
              onChange={(e) => onChangeProposedRateMajor(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
            />
          </div>

          <div>
            <label htmlFor="sim-rooms" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {locale === 'ar' ? 'عدد الغرف' : 'Requested Rooms'}
            </label>
            <input
              id="sim-rooms"
              type="number"
              min={1}
              value={rooms}
              onChange={(e) => onChangeRooms(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
            />
          </div>

          <div>
            <label htmlFor="sim-nights" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {locale === 'ar' ? 'عدد الليالي' : 'Stay Nights'}
            </label>
            <input
              id="sim-nights"
              type="number"
              min={1}
              value={nights}
              onChange={(e) => onChangeNights(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
            />
          </div>

          <div>
            <label htmlFor="sim-fb-rev" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {locale === 'ar'
                ? `إيراد الأغذية والفعاليات (${activeProperty.baseCurrency})`
                : `F&B / Event Revenue (${activeProperty.baseCurrency})`}
            </label>
            <input
              id="sim-fb-rev"
              type="text"
              inputMode="decimal"
              value={fbRevMajor}
              onChange={(e) => onChangeFbRevMajor(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
            />
          </div>

          <div>
            <label htmlFor="sim-campaign" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {locale === 'ar'
                ? `تكلفة الحملة (${activeProperty.baseCurrency})`
                : `Campaign Cost (${activeProperty.baseCurrency})`}
            </label>
            <input
              id="sim-campaign"
              type="text"
              inputMode="decimal"
              value={campaignCostMajor}
              onChange={(e) => onChangeCampaignCostMajor(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
            />
          </div>

          <div>
            <label htmlFor="sim-min-stay" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {locale === 'ar' ? 'قيد الحد الأدنى للإقامة (min_stay)' : 'Fence: min_stay (nights)'}
            </label>
            <input
              id="sim-min-stay"
              type="number"
              min={1}
              value={minStayFence}
              onChange={(e) => onChangeMinStayFence(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
            />
          </div>

          <div>
            <label htmlFor="sim-allotment" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {locale === 'ar' ? 'سقف الحصة (allotment_cap)' : 'Fence: allotment_cap (rooms)'}
            </label>
            <input
              id="sim-allotment"
              type="number"
              min={1}
              value={allotmentCap}
              onChange={(e) => onChangeAllotmentCap(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
            />
          </div>

          <div>
            <label htmlFor="sim-cutoff" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {locale === 'ar' ? 'أيام تحرير الحصة (cutoff_release_days)' : 'Fence: cutoff_release_days'}
            </label>
            <input
              id="sim-cutoff"
              type="number"
              min={0}
              value={cutoffReleaseDays}
              onChange={(e) => onChangeCutoffReleaseDays(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
            />
          </div>

          <div className="flex items-end pb-2">
            <label className="inline-flex items-center gap-2 text-sm font-medium text-[var(--ink-primary)]">
              <input
                type="checkbox"
                checked={nonPublicFlag}
                onChange={(e) => onChangeNonPublicFlag(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent-brass)]"
              />
              {locale === 'ar' ? 'سعر مغلق غير معلن (non_public_flag)' : 'Fence: non_public_flag'}
            </label>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-4 lg:col-span-5">
          {liveEval ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  {locale === 'ar' ? 'نتيجة المحرك الحتمية' : 'Deterministic Engine Verdict'}
                </span>
                <StatusBadge tone={liveEval.recommendedStatus === 'CLEAR' ? 'emerald' : 'crimson'}>
                  {liveEval.recommendedStatus === 'CLEAR' ? (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {liveEval.recommendedStatus}
                </StatusBadge>
              </div>

              <dl className="space-y-1.5 border-y border-[var(--border-ledger)] py-3 text-xs">
                <div className="flex justify-between">
                  <dt className="text-[var(--ink-muted)]">
                    {locale === 'ar' ? 'إجمالي الإيراد (غرف + أغذية)' : 'Gross Rev (Room + F&B)'}
                  </dt>
                  <dd className="font-mono-num font-semibold">
                    {formatMinorCurrency(
                      liveEval.mathSnapshot.proposed.grossRevenueMinor,
                      activeProperty.baseCurrency,
                      locale,
                    )}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--ink-muted)]">
                    {locale === 'ar' ? 'العمولة + رسوم الدفع + الحملة' : 'Comm + Pay Fees + Campaign'}
                  </dt>
                  <dd className="font-mono-num text-[var(--accent-crimson)]">
                    -
                    {formatMinorCurrency(
                      liveEval.mathSnapshot.proposed.commissionMinor +
                        liveEval.mathSnapshot.proposed.paymentFeeMinor +
                        liveEval.mathSnapshot.proposed.campaignCostMinor,
                      activeProperty.baseCurrency,
                      locale,
                    )}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--ink-muted)]">
                    {locale === 'ar' ? 'التكلفة المتغيرة للغرف' : 'Variable Room Cost'}
                  </dt>
                  <dd className="font-mono-num text-[var(--accent-crimson)]">
                    -
                    {formatMinorCurrency(
                      liveEval.mathSnapshot.proposed.variableRoomCostMinor,
                      activeProperty.baseCurrency,
                      locale,
                    )}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[var(--ink-muted)]">
                    {locale === 'ar' ? 'الربح المُزاح من المسار المنافس' : 'Displaced Profit'}
                  </dt>
                  <dd className="font-mono-num font-semibold text-[var(--accent-crimson)]">
                    -
                    {formatMinorCurrency(
                      liveEval.mathSnapshot.proposed.displacedProfitMinor,
                      activeProperty.baseCurrency,
                      locale,
                    )}
                  </dd>
                </div>
              </dl>

              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">
                  {locale === 'ar' ? 'صافي المساهمة الصافي' : 'Proposed Net Contribution'}
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-mono-num text-base font-bold ${
                    liveEval.mathSnapshot.proposed.netContributionMinor >= 0
                      ? 'text-[var(--accent-emerald)]'
                      : 'text-[var(--accent-crimson)]'
                  }`}
                >
                  {liveEval.mathSnapshot.proposed.netContributionMinor >= 0 ? (
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ArrowDownRight className="h-4 w-4" aria-hidden="true" />
                  )}
                  {formatMinorCurrency(
                    liveEval.mathSnapshot.proposed.netContributionMinor,
                    activeProperty.baseCurrency,
                    locale,
                  )}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--ink-muted)]">
                  {locale === 'ar' ? 'الفرق مقابل المسار المنافس' : 'Profit Delta vs Competing'}
                </span>
                <span
                  className={`font-mono-num font-semibold ${
                    liveEval.mathSnapshot.profitDeltaMinor >= 0
                      ? 'text-[var(--accent-emerald)]'
                      : 'text-[var(--accent-crimson)]'
                  }`}
                >
                  {formatMinorCurrency(
                    liveEval.mathSnapshot.profitDeltaMinor,
                    activeProperty.baseCurrency,
                    locale,
                  )}
                </span>
              </div>

              {liveEval.fenceViolations.length > 0 ? (
                <div className="space-y-1 pt-1">
                  {liveEval.fenceViolations.map((code) => (
                    <div
                      key={code}
                      className="rounded border border-red-200 bg-[var(--accent-crimson-soft)] px-2.5 py-1 text-xs font-medium text-[var(--accent-crimson)]"
                    >
                      {t.fenceLabels[code] || code}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="mt-4 space-y-2">
            {busy ? (
              <LoadingTimerBar locale={locale} forceActive forceLabel={t.stageCalculatingKpis} compact />
            ) : null}
            {submitError ? (
              <div role="alert" className="rounded bg-[var(--accent-crimson-soft)] px-3 py-2 text-xs text-[var(--accent-crimson)]">
                {submitError}
              </div>
            ) : null}
            {submitNotice ? (
              <div role="status" className="rounded bg-[var(--accent-emerald-soft)] px-3 py-2 text-xs text-[var(--accent-emerald)]">
                {submitNotice}
              </div>
            ) : null}
            <button
              type="submit"
              disabled={busy}
              className="login-interactive-btn w-full rounded-lg bg-[var(--ink-primary)] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
            >
              {isAuthenticated ? (busy ? t.evaluatingSaving : t.evaluateButton) : t.signInGoogle}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
