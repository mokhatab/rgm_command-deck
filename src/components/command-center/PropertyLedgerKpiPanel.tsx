'use client';

import { AlertTriangle, Lock, TrendingUp } from 'lucide-react';
import { getMessages } from '@/shared/i18n';
import { convertCurrencyMinor, formatBpsPercent, formatMinorCurrency } from '@/shared/money';
import { PREVIEW_SCORECARDS } from '@/shared/previewFixtures';
import type {
  CurrencyCode,
  FxRate,
  LocaleCode,
  Property,
  PropertyCommandSummary,
} from '@/shared/types';
import { StatusBadge } from '../ui/StatusBadge';

export interface PropertyLedgerKpiPanelProps {
  locale: LocaleCode;
  reportingCurrency: CurrencyCode;
  activeProperty: Property;
  activeSummary: PropertyCommandSummary | null;
  fxRates: FxRate[];
}

export function PropertyLedgerKpiPanel({
  locale,
  reportingCurrency,
  activeProperty,
  activeSummary,
  fxRates,
}: PropertyLedgerKpiPanelProps) {
  const t = getMessages(locale);

  return (
    <section
      aria-labelledby="command-center-h1"
      className="promax-card rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-ledger)] pb-4">
        <div>
          <h1 id="command-center-h1" className="text-xl font-bold text-[var(--ink-primary)]">
            {locale === 'ar' ? activeProperty.nameAr : activeProperty.nameEn}
          </h1>
          <p className="mt-0.5 text-sm text-[var(--ink-muted)]">
            {locale === 'ar'
              ? `لوحة التحكم التنفيذية لكل فندق • السعة: ${activeProperty.totalRooms} غرفة • عملة الأساس: ${activeProperty.baseCurrency}`
              : `One-Page Property Commercial Ledger • Capacity: ${activeProperty.totalRooms} rooms • Base Currency: ${activeProperty.baseCurrency}`}
          </p>
        </div>
        {activeSummary ? (
          <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs">
            <span className="text-[var(--ink-muted)]">{t.fxSnapshotLabel}: </span>
            <span className="font-mono-num font-semibold text-[var(--ink-primary)]">
              1 {activeProperty.baseCurrency} → {(activeSummary.fxRateMicros / 1_000_000).toFixed(4)}{' '}
              {reportingCurrency}
            </span>
            <span className="ms-2 text-[var(--ink-muted)]">({activeSummary.fxEffectiveDate})</span>
          </div>
        ) : null}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="promax-card rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3.5">
          <div className="text-xs font-medium text-[var(--ink-muted)]">{t.kpiNetRevpar}</div>
          <div className="mt-1 font-mono-num text-lg font-bold text-[var(--ink-primary)]">
            {formatMinorCurrency(activeSummary?.netRevparMinor ?? 695_000, reportingCurrency, locale)}
          </div>
        </div>
        <div className="promax-card rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3.5">
          <div className="text-xs font-medium text-[var(--ink-muted)]">{t.kpiGoppar}</div>
          <div className="mt-1 font-mono-num text-lg font-bold text-[var(--accent-emerald)]">
            {formatMinorCurrency(activeSummary?.gopparMinor ?? 545_000, reportingCurrency, locale)}
          </div>
        </div>
        <div className="promax-card rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3.5">
          <div className="text-xs font-medium text-[var(--ink-muted)]">{t.kpiAcqCost}</div>
          <div className="mt-1 font-mono-num text-lg font-bold text-[var(--ink-primary)]">
            {formatBpsPercent(activeSummary?.channelAcqCostBps ?? 920)}
          </div>
        </div>
        <div className="promax-card rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3.5">
          <div className="text-xs font-medium text-[var(--ink-muted)]">{t.kpiActiveConflicts}</div>
          <div className="mt-1 flex items-center gap-1.5 font-mono-num text-lg font-bold text-[var(--accent-crimson)]">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            {activeSummary?.activeConflictsCount ?? 1}
          </div>
        </div>
        <div className="promax-card rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3.5">
          <div className="text-xs font-medium text-[var(--ink-muted)]">{t.kpiPendingRgm}</div>
          <div className="mt-1 flex items-center gap-1.5 font-mono-num text-lg font-bold text-[var(--accent-brass)]">
            <Lock className="h-4 w-4" aria-hidden="true" />
            {activeSummary?.pendingRgmCount ?? 1}
          </div>
        </div>
        <div className="promax-card rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3.5">
          <div className="text-xs font-medium text-[var(--ink-muted)]">{t.kpiUnsoldAllotment}</div>
          <div className="mt-1 flex items-center gap-1.5 font-mono-num text-lg font-bold text-[var(--ink-primary)]">
            <TrendingUp className="h-4 w-4" aria-hidden="true" />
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
                      locale,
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
                      locale,
                    )}
                  </td>
                  <td data-label={t.colAcqCost} className="font-mono-num text-sm">
                    {formatBpsPercent(row.acqCostBps)}
                  </td>
                  <td data-label={t.colStatus}>
                    <StatusBadge
                      tone={row.status === 'OPEN' ? 'emerald' : row.status === 'RESTRICTED' ? 'amber' : 'crimson'}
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
  );
}
