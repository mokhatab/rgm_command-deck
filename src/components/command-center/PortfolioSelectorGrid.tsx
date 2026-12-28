'use client';

import { Building2 } from 'lucide-react';
import { getMessages } from '@/shared/i18n';
import { formatBpsPercent, formatMinorCurrency } from '@/shared/money';
import type { CurrencyCode, LocaleCode, PropertyCommandSummary } from '@/shared/types';

export interface PortfolioSelectorGridProps {
  locale: LocaleCode;
  reportingCurrency: CurrencyCode;
  summaries: PropertyCommandSummary[];
  activePropertyId: string | undefined;
  onSelectProperty: (id: string) => void;
}

export function PortfolioSelectorGrid({
  locale,
  reportingCurrency,
  summaries,
  activePropertyId,
  onSelectProperty,
}: PortfolioSelectorGridProps) {
  if (summaries.length === 0) {
    return null;
  }

  const t = getMessages(locale);

  return (
    <section aria-label={t.activeProperty} className="grid gap-3 md:grid-cols-3">
      {summaries.map((sum) => {
        const isSelected = sum.property.id === activePropertyId;
        return (
          <button
            key={sum.property.id}
            type="button"
            onClick={() => onSelectProperty(sum.property.id)}
            className={`promax-card rounded-xl border p-4 text-start transition ${
              isSelected
                ? 'border-[var(--accent-brass)] bg-white shadow-sm ring-1 ring-[var(--accent-brass)]'
                : 'border-[var(--border-ledger)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--accent-brass)]">
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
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
  );
}
