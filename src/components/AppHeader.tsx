'use client';

import type { User } from 'firebase/auth';
import { Globe, Layers, LogIn, LogOut, ShieldCheck } from 'lucide-react';
import { getMessages } from '@/shared/i18n';
import type { CurrencyCode, LocaleCode, Tenant } from '@/shared/types';

export type TabKey = 'command' | 'conflicts' | 'playbooks' | 'ingestion' | 'governance';

interface AppHeaderProps {
  locale: LocaleCode;
  reportingCurrency: CurrencyCode;
  activeTab: TabKey;
  pendingCount: number;
  authReady: boolean;
  user: User | null;
  tenant?: Tenant;
  onSelectCurrency: (cur: CurrencyCode) => void;
  onToggleLocale: () => void;
  onSelectTab: (tab: TabKey) => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

export function AppHeader({
  locale,
  reportingCurrency,
  activeTab,
  pendingCount,
  authReady,
  user,
  tenant,
  onSelectCurrency,
  onToggleLocale,
  onSelectTab,
  onSignIn,
  onSignOut,
}: AppHeaderProps) {
  const t = getMessages(locale);

  const navItems: Array<[TabKey, string]> = [
    ['command', t.navCommandCenter],
    ['conflicts', `${t.navConflicts}${pendingCount > 0 ? ` (${pendingCount})` : ''}`],
    ['playbooks', t.navPlaybooks],
    ['ingestion', t.navIngestion],
    ['governance', t.navGovernance],
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-ledger)] bg-[var(--bg-surface)]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--ink-primary)] text-[#e5c27b]">
            <Layers className="h-5 w-5" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-tight text-[var(--ink-primary)]">
                {t.brandTitle}
              </span>
              {tenant ? (
                <span className="hidden rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--ink-secondary)] sm:inline-block">
                  {locale === 'ar' ? tenant.nameAr : tenant.nameEn}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-[var(--ink-muted)]">{t.brandSubtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-0.5 text-xs font-mono-num">
            {(['EGP', 'USD', 'EUR'] as CurrencyCode[]).map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => onSelectCurrency(cur)}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  reportingCurrency === cur
                    ? 'bg-[var(--ink-primary)] text-white'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {cur}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleLocale}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
          >
            <Globe className="h-3.5 w-3.5 text-[var(--accent-brass)]" />
            {locale === 'en' ? 'العربية (RTL)' : 'English (LTR)'}
          </button>

          {authReady && user ? (
            <div className="flex items-center gap-2">
              <span className="hidden items-center gap-1.5 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium sm:inline-flex">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />
                {user.displayName || user.email}
              </span>
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
              >
                <LogOut className="h-3.5 w-3.5" />
                {t.signOut}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ink-primary)] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-95"
            >
              <LogIn className="h-3.5 w-3.5" />
              {t.signInGoogle}
            </button>
          )}
        </div>
      </div>

      <nav
        aria-label={t.navPrimaryAria}
        className="mx-auto flex max-w-7xl gap-1 overflow-x-auto border-t border-[var(--border-ledger)] px-4 sm:px-6"
      >
        {navItems.map(([key, label]) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelectTab(key)}
              className={`shrink-0 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition sm:text-sm ${
                active
                  ? 'border-[var(--accent-brass)] text-[var(--ink-primary)]'
                  : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
