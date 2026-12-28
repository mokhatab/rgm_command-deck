'use client';

import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  Calculator,
  CheckCircle2,
  Lock,
  TrendingUp,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { evaluateSpecialRate } from '@/shared/engine';
import { getMessages } from '@/shared/i18n';
import {
  convertCurrencyMinor,
  formatBpsPercent,
  formatMinorCurrency,
  parseMajorStringToMinor,
} from '@/shared/money';
import {
  PREVIEW_CHANNELS,
  PREVIEW_PIPELINES,
  PREVIEW_PROPERTY,
  PREVIEW_SCORECARDS,
} from '@/shared/previewFixtures';
import type {
  Channel,
  CurrencyCode,
  FxRate,
  LocaleCode,
  Pipeline,
  PropertyCommandSummary,
} from '@/shared/types';
import { StatusBadge } from './ui/StatusBadge';

interface CommandCenterViewProps {
  locale: LocaleCode;
  reportingCurrency: CurrencyCode;
  isAuthenticated: boolean;
  summaries: PropertyCommandSummary[];
  selectedPropertyId: string;
  onSelectProperty: (id: string) => void;
  channels: Channel[];
  pipelines: Pipeline[];
  fxRates: FxRate[];
  onEvaluateAndPersist: (payload: Record<string, unknown>) => Promise<void>;
  onRequireSignIn: () => Promise<void>;
}

export function CommandCenterView({
  locale,
  reportingCurrency,
  isAuthenticated,
  summaries,
  selectedPropertyId,
  onSelectProperty,
  channels,
  pipelines,
  fxRates,
  onEvaluateAndPersist,
  onRequireSignIn,
}: CommandCenterViewProps) {
  const t = getMessages(locale);

  const activeSummary =
    summaries.find((s) => s.property.id === selectedPropertyId) || summaries[0] || null;
  const activeProp = activeSummary?.property || PREVIEW_PROPERTY;

  const propPipelines: [Pipeline, Pipeline, ...Pipeline[]] = useMemo(() => {
    const list = pipelines.filter((p) => p.propertyId === activeProp.id);
    const first = list[0];
    const second = list[1];
    if (!first) return PREVIEW_PIPELINES;
    if (!second) return [first, first];
    return [first, second, ...list.slice(2)];
  }, [pipelines, activeProp.id]);

  const propChannels: [Channel, ...Channel[]] = useMemo(() => {
    const list = channels.filter((c) => c.propertyId === activeProp.id);
    const first = list[0];
    if (!first) return PREVIEW_CHANNELS;
    return [first, ...list.slice(1)];
  }, [channels, activeProp.id]);

  const today = new Date().toISOString().slice(0, 10);
  const in30Days = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  const in3Days = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);

  const [proposedPipelineId, setProposedPipelineId] = useState(
    propPipelines[1].id || propPipelines[0].id
  );
  const [competingPipelineId, setCompetingPipelineId] = useState(propPipelines[0].id);
  const [barMajor, setBarMajor] = useState('9500.00');
  const [proposedRateMajor, setProposedRateMajor] = useState('6400.00');
  const [rooms, setRooms] = useState(10);
  const [nights, setNights] = useState(3);
  const [fbRevMajor, setFbRevMajor] = useState('9000.00');
  const [campaignCostMajor, setCampaignCostMajor] = useState('450.00');
  const [minStayFence, setMinStayFence] = useState(2);
  const [allotmentCap, setAllotmentCap] = useState(15);
  const [nonPublicFlag, setNonPublicFlag] = useState(true);
  const [cutoffReleaseDays, setCutoffReleaseDays] = useState(5);
  const [busy, setBusy] = useState(false);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Sync simulator baseline rates & pipeline dropdowns when active property changes
  useEffect(() => {
    const pList = pipelines.filter((p) => p.propertyId === activeProp.id);
    const first = pList[0] ?? PREVIEW_PIPELINES[0];
    const second = pList[1] ?? first;
    setProposedPipelineId(second.id);
    setCompetingPipelineId(first.id);

    const barStr = (activeProp.barDefaultMinor / 100).toFixed(2);
    const specialStr = ((activeProp.barDefaultMinor * 68) / 10000).toFixed(2);
    setBarMajor(barStr);
    setProposedRateMajor(specialStr);
    setFbRevMajor(activeProp.baseCurrency === 'USD' ? '1200.00' : '9000.00');
    setCampaignCostMajor(activeProp.baseCurrency === 'USD' ? '120.00' : '450.00');
  }, [activeProp.id, activeProp.barDefaultMinor, activeProp.baseCurrency, pipelines]);

  const liveEval = useMemo(() => {
    const pPip = propPipelines.find((p) => p.id === proposedPipelineId) ?? propPipelines[1];
    const cPip = propPipelines.find((p) => p.id === competingPipelineId) ?? propPipelines[0];
    const pCh = propChannels.find((c) => c.id === pPip.channelId) ?? propChannels[0];
    const cCh = propChannels.find((c) => c.id === cPip.channelId) ?? propChannels[0];

    try {
      const barMinor = parseMajorStringToMinor(barMajor || '0');
      const propRateMinor = parseMajorStringToMinor(proposedRateMajor || '0');
      const fbMinor = parseMajorStringToMinor(fbRevMajor || '0');
      const campMinor = parseMajorStringToMinor(campaignCostMajor || '0');

      return evaluateSpecialRate({
        property: activeProp,
        proposedPipeline: pPip,
        proposedChannel: pCh,
        competingPipeline: cPip,
        competingChannel: cCh,
        currency: activeProp.baseCurrency,
        barReferenceMinor: barMinor,
        proposedRateMinor: propRateMinor,
        allowedVarianceBps: 2000,
        isSpecialRate: true,
        fences: {
          pipelineId: pPip.id,
          marketSegment: pPip.marketSegment,
          validFrom: today,
          validTo: in30Days,
          allotmentCap,
          roomsSold: 0,
          minStay: minStayFence,
          nonPublicFlag,
          cutoffReleaseDays,
        },
        checkInDate: today,
        checkOutDate: in3Days,
        rooms: Math.max(1, rooms),
        nights: Math.max(1, nights),
        fbRevMinor: fbMinor,
        campaignCostMinor: campMinor,
        fxSnapshotDate: today,
        fxRatesUsed: { EGP: 1_000_000, USD: 49_500_000, EUR: 53_800_000 },
      });
    } catch {
      return null;
    }
  }, [
    propPipelines,
    propChannels,
    proposedPipelineId,
    competingPipelineId,
    barMajor,
    proposedRateMajor,
    fbRevMajor,
    campaignCostMajor,
    activeProp,
    today,
    in30Days,
    in3Days,
    allotmentCap,
    minStayFence,
    nonPublicFlag,
    cutoffReleaseDays,
    rooms,
    nights,
  ]);

  const handlePersistEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitNotice(null);
    if (!isAuthenticated) {
      await onRequireSignIn();
      return;
    }
    const pPip = propPipelines.find((p) => p.id === proposedPipelineId) ?? propPipelines[0];
    const cPip = propPipelines.find((p) => p.id === competingPipelineId) ?? propPipelines[0];
    setBusy(true);
    try {
      await onEvaluateAndPersist({
        propertyId: activeProp.id,
        proposedPipelineId: pPip.id,
        competingPipelineId: cPip.id,
        currency: activeProp.baseCurrency,
        barReferenceMajor: barMajor,
        proposedRateMajor,
        allowedVarianceBps: 2000,
        isSpecialRate: true,
        checkInDate: today,
        checkOutDate: in3Days,
        rooms,
        nights,
        fbRevMajor,
        campaignCostMajor,
        fences: {
          pipelineId: pPip.id,
          marketSegment: pPip.marketSegment,
          validFrom: today,
          validTo: in30Days,
          allotmentCap,
          roomsSold: 0,
          minStay: minStayFence,
          nonPublicFlag,
          cutoffReleaseDays,
        },
        persist: true,
      });
      setSubmitNotice(t.evaluationPersisted);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {summaries.length > 0 ? (
        <section aria-label={t.activeProperty} className="grid gap-3 md:grid-cols-3">
          {summaries.map((sum) => {
            const isSelected = sum.property.id === activeSummary?.property.id;
            return (
              <button
                key={sum.property.id}
                type="button"
                onClick={() => onSelectProperty(sum.property.id)}
                className={`rounded-xl border p-4 text-start transition ${
                  isSelected
                    ? 'border-[var(--accent-brass)] bg-white shadow-sm ring-1 ring-[var(--accent-brass)]'
                    : 'border-[var(--border-ledger)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--accent-brass)]">
                    <Building2 className="h-3.5 w-3.5" />
                    {sum.property.code}
                  </span>
                  <span className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono-num text-xs font-medium text-[var(--ink-secondary)]">
                    {formatBpsPercent(sum.occupancyBps)} {t.occupancySuffix}
                  </span>
                </div>
                <div className="mt-1.5 text-base font-semibold text-[var(--ink-primary)]">
                  {locale === 'ar' ? sum.property.nameAr : sum.property.nameEn}
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-[var(--ink-muted)]">
                  <span>{locale === 'ar' ? sum.property.cityAr : sum.property.cityEn}</span>
                  <span className="font-mono-num font-semibold text-[var(--ink-primary)]">
                    {t.kpiGoppar}: {formatMinorCurrency(sum.gopparMinor, reportingCurrency, locale)}
                  </span>
                </div>
              </button>
            );
          })}
        </section>
      ) : null}

      <section
        aria-labelledby="command-center-h1"
        className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-ledger)] pb-4">
          <div>
            <h1 id="command-center-h1" className="text-xl font-bold text-[var(--ink-primary)]">
              {locale === 'ar' ? activeProp.nameAr : activeProp.nameEn}
            </h1>
            <p className="mt-0.5 text-sm text-[var(--ink-muted)]">
              {locale === 'ar'
                ? `لوحة التحكم التنفيذية لكل فندق • السعة: ${activeProp.totalRooms} غرفة • عملة الأساس: ${activeProp.baseCurrency}`
                : `One-Page Property Commercial Ledger • Capacity: ${activeProp.totalRooms} rooms • Base Currency: ${activeProp.baseCurrency}`}
            </p>
          </div>
          {activeSummary ? (
            <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs">
              <span className="text-[var(--ink-muted)]">{t.fxSnapshotLabel}: </span>
              <span className="font-mono-num font-semibold text-[var(--ink-primary)]">
                1 {activeProp.baseCurrency} → {(activeSummary.fxRateMicros / 1_000_000).toFixed(4)}{' '}
                {reportingCurrency}
              </span>
              <span className="ms-2 text-[var(--ink-muted)]">({activeSummary.fxEffectiveDate})</span>
            </div>
          ) : null}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">{t.kpiNetRevpar}</div>
            <div className="mt-1 font-mono-num text-lg font-bold text-[var(--ink-primary)]">
              {formatMinorCurrency(activeSummary?.netRevparMinor ?? 695_000, reportingCurrency, locale)}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">{t.kpiGoppar}</div>
            <div className="mt-1 font-mono-num text-lg font-bold text-[var(--accent-emerald)]">
              {formatMinorCurrency(activeSummary?.gopparMinor ?? 545_000, reportingCurrency, locale)}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">{t.kpiAcqCost}</div>
            <div className="mt-1 font-mono-num text-lg font-bold text-[var(--ink-primary)]">
              {formatBpsPercent(activeSummary?.channelAcqCostBps ?? 920)}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">{t.kpiActiveConflicts}</div>
            <div className="mt-1 flex items-center gap-1.5 font-mono-num text-lg font-bold text-[var(--accent-crimson)]">
              <AlertTriangle className="h-4 w-4" />
              {activeSummary?.activeConflictsCount ?? 1}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">{t.kpiPendingRgm}</div>
            <div className="mt-1 flex items-center gap-1.5 font-mono-num text-lg font-bold text-[var(--accent-brass)]">
              <Lock className="h-4 w-4" />
              {activeSummary?.pendingRgmCount ?? 1}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">{t.kpiUnsoldAllotment}</div>
            <div className="mt-1 flex items-center gap-1.5 font-mono-num text-lg font-bold text-[var(--ink-primary)]">
              <TrendingUp className="h-4 w-4" />
              {activeSummary?.unsoldAllotmentRooms ?? 25}
            </div>
          </div>
        </div>

        <div className="mt-6">
          <div tabIndex={0} role="region" aria-labelledby="pipeline-table-caption" className="ledger-table-region">
            <table className="ledger-table">
              <caption
                id="pipeline-table-caption"
                className="border-b border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-4 py-2.5 text-start text-sm font-semibold text-[var(--ink-primary)]"
              >
                {t.pipelineComparisonCaption}
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
                    {t.colPipeline}
                  </th>
                  <th scope="col" className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
                    {t.colChannel}
                  </th>
                  <th scope="col" className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
                    {t.colSegment}
                  </th>
                  <th scope="col" className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
                    {t.colGrossRev}
                  </th>
                  <th scope="col" className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
                    {t.colNetContribution}
                  </th>
                  <th scope="col" className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
                    {t.colAcqCost}
                  </th>
                  <th scope="col" className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
                    {t.colStatus}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(activeSummary?.pipelineScorecards || PREVIEW_SCORECARDS).map((row) => (
                  <tr key={row.pipeline.id}>
                    <th scope="row" className="text-sm text-[var(--ink-primary)]">
                      <div>{locale === 'ar' ? row.pipeline.nameAr : row.pipeline.nameEn}</div>
                      <div className="font-mono-num text-xs font-normal text-[var(--ink-muted)]">
                        {row.pipeline.code}
                      </div>
                    </th>
                    <td data-label={t.colChannel} className="text-sm text-[var(--ink-secondary)]">
                      {locale === 'ar' ? row.channel.nameAr : row.channel.nameEn}
                    </td>
                    <td data-label={t.colSegment} className="font-mono-num text-xs text-[var(--ink-muted)]">
                      {row.pipeline.marketSegment}
                    </td>
                    <td data-label={t.colGrossRev} className="font-mono-num text-sm">
                      {formatMinorCurrency(
                        activeSummary
                          ? row.grossRevMinor
                          : convertCurrencyMinor(row.grossRevMinor, 'EGP', reportingCurrency, fxRates).convertedMinor,
                        reportingCurrency,
                        locale
                      )}
                    </td>
                    <td
                      data-label={t.colNetContribution}
                      className="font-mono-num text-sm font-semibold text-[var(--accent-emerald)]"
                    >
                      {formatMinorCurrency(
                        activeSummary
                          ? row.netContributionMinor
                          : convertCurrencyMinor(row.netContributionMinor, 'EGP', reportingCurrency, fxRates)
                              .convertedMinor,
                        reportingCurrency,
                        locale
                      )}
                    </td>
                    <td data-label={t.colAcqCost} className="font-mono-num text-sm">
                      {formatBpsPercent(row.acqCostBps)}
                    </td>
                    <td data-label={t.colStatus}>
                      <StatusBadge
                        tone={
                          row.status === 'OPEN' ? 'emerald' : row.status === 'RESTRICTED' ? 'amber' : 'crimson'
                        }
                      >
                        {row.status}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="sim-heading"
        className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-ledger)] pb-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]">
              <Calculator className="h-5 w-5" />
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

        <form onSubmit={handlePersistEvaluation} className="mt-4 grid gap-6 lg:grid-cols-12">
          <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
            <div>
              <label htmlFor="sim-proposed-pipeline" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {locale === 'ar' ? 'مسار السعر الخاص المقترح' : 'Proposed Special-Rate Pipeline'}
              </label>
              <select
                id="sim-proposed-pipeline"
                value={proposedPipelineId}
                onChange={(e) => setProposedPipelineId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
              >
                {propPipelines.map((p) => (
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
                onChange={(e) => setCompetingPipelineId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
              >
                {propPipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {locale === 'ar' ? p.nameAr : p.nameEn} ({p.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sim-bar-rate" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {locale === 'ar'
                  ? `السعر الأساسي BAR (${activeProp.baseCurrency})`
                  : `Best Available Rate (${activeProp.baseCurrency})`}
              </label>
              <input
                id="sim-bar-rate"
                type="text"
                inputMode="decimal"
                value={barMajor}
                onChange={(e) => setBarMajor(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
              />
            </div>

            <div>
              <label htmlFor="sim-proposed-rate" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {locale === 'ar'
                  ? `السعر الخاص المقترح (${activeProp.baseCurrency})`
                  : `Proposed Special Rate (${activeProp.baseCurrency})`}
              </label>
              <input
                id="sim-proposed-rate"
                type="text"
                inputMode="decimal"
                value={proposedRateMajor}
                onChange={(e) => setProposedRateMajor(e.target.value)}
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
                onChange={(e) => setRooms(Number(e.target.value))}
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
                onChange={(e) => setNights(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
              />
            </div>

            <div>
              <label htmlFor="sim-fb-rev" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {locale === 'ar'
                  ? `إيراد الأغذية والفعاليات (${activeProp.baseCurrency})`
                  : `F&B / Event Revenue (${activeProp.baseCurrency})`}
              </label>
              <input
                id="sim-fb-rev"
                type="text"
                inputMode="decimal"
                value={fbRevMajor}
                onChange={(e) => setFbRevMajor(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
              />
            </div>

            <div>
              <label htmlFor="sim-campaign" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {locale === 'ar'
                  ? `تكلفة الحملة (${activeProp.baseCurrency})`
                  : `Campaign Cost (${activeProp.baseCurrency})`}
              </label>
              <input
                id="sim-campaign"
                type="text"
                inputMode="decimal"
                value={campaignCostMajor}
                onChange={(e) => setCampaignCostMajor(e.target.value)}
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
                onChange={(e) => setMinStayFence(Number(e.target.value))}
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
                onChange={(e) => setAllotmentCap(Number(e.target.value))}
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
                onChange={(e) => setCutoffReleaseDays(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
              />
            </div>

            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-sm font-medium text-[var(--ink-primary)]">
                <input
                  type="checkbox"
                  checked={nonPublicFlag}
                  onChange={(e) => setNonPublicFlag(e.target.checked)}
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
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" />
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
                        activeProp.baseCurrency,
                        locale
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
                        activeProp.baseCurrency,
                        locale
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
                        activeProp.baseCurrency,
                        locale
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
                        activeProp.baseCurrency,
                        locale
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
                      <ArrowUpRight className="h-4 w-4" />
                    ) : (
                      <ArrowDownRight className="h-4 w-4" />
                    )}
                    {formatMinorCurrency(
                      liveEval.mathSnapshot.proposed.netContributionMinor,
                      activeProp.baseCurrency,
                      locale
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
                      activeProp.baseCurrency,
                      locale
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
                className="w-full rounded-lg bg-[var(--ink-primary)] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
              >
                {isAuthenticated ? (busy ? t.evaluatingSaving : t.evaluateButton) : t.signInGoogle}
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
