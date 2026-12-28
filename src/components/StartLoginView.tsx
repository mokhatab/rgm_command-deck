'use client';

import {
  Building2,
  CheckCircle2,
  ExternalLink,
  Globe,
  Layers,
  Lock,
  LogIn,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getMessages } from '@/shared/i18n';
import type { CurrencyCode, LocaleCode, RoleCode } from '@/shared/types';
import { LoadingTimerBar } from './ui/LoadingTimerBar';
import { ProMaxSurface } from './ui/ProMaxSurface';

interface StartLoginViewProps {
  locale: LocaleCode;
  reportingCurrency: CurrencyCode;
  groupNameEn: string;
  groupNameAr: string;
  signingIn: boolean;
  authError: string | null;
  standaloneLoginUrl: string | null;
  onSelectLocale: (locale: LocaleCode) => void;
  onSelectCurrency: (currency: CurrencyCode) => void;
  onChangeGroupNameEn: (value: string) => void;
  onChangeGroupNameAr: (value: string) => void;
  onSignIn: () => Promise<void>;
}

const PREVIEW_METRICS: Record<
  CurrencyCode,
  { revpar: string; netShield: string; goppar: string; fxRate: string }
> = {
  EGP: {
    revpar: '7,480.00 EGP',
    netShield: '+642,500.00 EGP',
    goppar: '4,295.00 EGP',
    fxRate: '1.0000 Base',
  },
  USD: {
    revpar: '152.65 USD',
    netShield: '+13,112.24 USD',
    goppar: '87.65 USD',
    fxRate: '49.0000 EGP',
  },
  EUR: {
    revpar: '140.38 EUR',
    netShield: '+12,057.80 EUR',
    goppar: '80.60 EUR',
    fxRate: '53.2850 EGP',
  },
};

export function StartLoginView({
  locale,
  reportingCurrency,
  groupNameEn,
  groupNameAr,
  signingIn,
  authError,
  standaloneLoginUrl,
  onSelectLocale,
  onSelectCurrency,
  onChangeGroupNameEn,
  onChangeGroupNameAr,
  onSignIn,
}: StartLoginViewProps) {
  const t = getMessages(locale);
  const STEP_CYCLE_MS = 5200;
  const [activeStep, setActiveStep] = useState<0 | 1 | 2>(0);
  const [roleFocus, setRoleFocus] = useState<RoleCode>('REGIONAL_GM');
  const [motionPaused, setMotionPaused] = useState(false);
  const [stageHovered, setStageHovered] = useState(false);
  const [cycleProgress, setCycleProgress] = useState(8);
  const [remainingSeconds, setRemainingSeconds] = useState(5.2);
  const elapsedCycleMsRef = useRef(0);

  const handleSelectStep = (stepIndex: 0 | 1 | 2) => {
    elapsedCycleMsRef.current = 0;
    setActiveStep(stepIndex);
    setCycleProgress(4);
    setRemainingSeconds(STEP_CYCLE_MS / 1000);
  };

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setCycleProgress(100);
      setRemainingSeconds(0);
      return;
    }
    if (motionPaused || stageHovered) {
      return;
    }

    const tickMs = 100;
    const timer = window.setInterval(() => {
      elapsedCycleMsRef.current += tickMs;
      if (elapsedCycleMsRef.current >= STEP_CYCLE_MS) {
        elapsedCycleMsRef.current = 0;
        setActiveStep((prev) => ((prev + 1) % 3) as 0 | 1 | 2);
      }
      const ratio = Math.min(1, elapsedCycleMsRef.current / STEP_CYCLE_MS);
      setCycleProgress(Math.max(4, Math.round(ratio * 100)));
      setRemainingSeconds(Math.max(0, (STEP_CYCLE_MS - elapsedCycleMsRef.current) / 1000));
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [motionPaused, stageHovered]);

  const metrics = PREVIEW_METRICS[reportingCurrency];
  const displayGroupName =
    locale === 'ar'
      ? groupNameAr.trim() || 'مجموعة فنادق ومنتجعات ريتال فيو'
      : groupNameEn.trim() || 'Retal View Hotels & Resorts';

  const steps = [
    {
      index: 0 as const,
      title: t.loginStep1Title,
      body: t.loginStep1Body,
      badge: locale === 'ar' ? 'قفل ١٤ ليلة • حصة ٧ أيام' : '14-Night Fence • 7d Cutoff',
      metricLabel: locale === 'ar' ? 'حد الانحراف المسموح BAR' : 'BAR Variance Ceiling',
      metricValue: '-18.0% / 14N Min',
    },
    {
      index: 1 as const,
      title: t.loginStep2Title,
      body: t.loginStep2Body,
      badge: locale === 'ar' ? 'دقة وحدات فرعية بدون كسور' : 'Exact Minor-Unit Margin',
      metricLabel: t.loginPreviewDeltaLabel,
      metricValue: metrics.netShield,
    },
    {
      index: 2 as const,
      title: t.loginStep3Title,
      body: t.loginStep3Body,
      badge:
        roleFocus === 'REGIONAL_GM'
          ? locale === 'ar'
            ? 'تفويض المدير الإقليمي + TOTP'
            : 'RGM + TOTP Authorized'
          : locale === 'ar'
            ? 'محجوز لموافقة المدير الإقليمي'
            : 'Escalates to PENDING_RGM',
      metricLabel: locale === 'ar' ? 'حالة البوابة التفاعلية' : 'Gate Posture',
      metricValue: roleFocus === 'REGIONAL_GM' ? 'MFA Enforced (SHA-1)' : 'PENDING_RGM Hold',
    },
  ];

  const activeStage = steps[activeStep] ?? steps[0]!;

  const roleOptions: Array<{ code: RoleCode; label: string; icon: typeof ShieldCheck }> = [
    { code: 'REGIONAL_GM', label: t.loginRoleRgm, icon: ShieldCheck },
    { code: 'HOTEL_GM', label: t.loginRoleHotelGm, icon: Building2 },
    { code: 'SALES_MANAGER', label: t.loginRoleSales, icon: TrendingUp },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSignIn();
  };

  return (
    <ProMaxSurface
      data-motion-paused={motionPaused || stageHovered ? 'true' : 'false'}
      className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
    >
      <div className="mx-auto flex min-h-dvh max-w-7xl flex-col justify-between px-4 py-5 sm:px-6 lg:py-8">
        {/* Top Gateway Bar */}
        <header className="login-stagger-item flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-ledger)] pb-4" style={{ '--stagger': 0 } as React.CSSProperties}>
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--ink-primary)] text-[#e5c27b] shadow-sm">
              <Layers className="h-5 w-5" />
            </span>
            <div>
              <div className="text-base font-bold tracking-tight text-[var(--ink-primary)]">{t.brandTitle}</div>
              <p className="text-xs text-[var(--ink-muted)]">{t.brandSubtitle}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setMotionPaused((p) => !p)}
              className="login-interactive-btn inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
            >
              {motionPaused ? <Play className="h-3.5 w-3.5 text-[var(--accent-brass)]" /> : <Pause className="h-3.5 w-3.5 text-[var(--accent-brass)]" />}
              <span>{motionPaused ? t.loginResumeMotion : t.loginPauseMotion}</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectLocale(locale === 'en' ? 'ar' : 'en')}
              className="login-interactive-btn inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
            >
              <Globe className="h-3.5 w-3.5 text-[var(--accent-brass)]" />
              {locale === 'en' ? 'العربية (RTL)' : 'English (LTR)'}
            </button>
          </div>
        </header>

        {/* Main Split Interactive Stage + Start Login Form */}
        <main id="main-content" tabIndex={-1} className="my-auto grid items-center gap-8 py-8 lg:grid-cols-12">
          {/* Left / Start Stage */}
          <section className="space-y-6 lg:col-span-7">
            <div className="login-stagger-item space-y-3" style={{ '--stagger': 1 } as React.CSSProperties}>
              <p className="border-s-2 border-[var(--accent-brass)] ps-3 text-xs font-bold tracking-wider text-[var(--accent-brass)]">
                {t.loginPill}
              </p>
              <h1 className="text-balance text-3xl font-bold tracking-tight text-[var(--ink-primary)] sm:text-4xl">
                {t.loginHeroTitle}
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-[var(--ink-secondary)] sm:text-base">
                {t.loginHeroLead}
              </p>
            </div>

            {/* Interactive Animated Telemetry & 3-Step Gate Preview */}
            <ProMaxSurface
              showRim
              onMouseEnter={() => setStageHovered(true)}
              onMouseLeave={() => setStageHovered(false)}
              onFocus={() => setStageHovered(true)}
              onBlur={() => setStageHovered(false)}
              className="promax-card login-stagger-item rounded-2xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5 shadow-sm"
              style={{ '--stagger': 2 } as React.CSSProperties}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-ledger)] pb-3.5">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                    {t.loginPreviewStageLabel}
                  </span>
                  <div className="mt-0.5 text-sm font-bold text-[var(--ink-primary)]">{displayGroupName}</div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-brass)]/30 bg-[var(--accent-brass-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--accent-brass)]">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    {t.pointerGlowHint}
                  </span>
                  <span className="rounded-md border border-[var(--border-ledger)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--ink-secondary)]">
                    {t.loginPreviewProperties}
                  </span>
                </div>
              </div>

              {/* Dynamic Currency KPI Bar */}
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3">
                  <div className="text-[11px] font-medium text-[var(--ink-muted)]">{t.kpiNetRevpar}</div>
                  <div className="mt-1 font-mono-num text-base font-bold text-[var(--ink-primary)]">
                    {metrics.revpar}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3">
                  <div className="text-[11px] font-medium text-[var(--ink-muted)]">{t.kpiGoppar}</div>
                  <div className="mt-1 font-mono-num text-base font-bold text-[var(--accent-emerald)]">
                    {metrics.goppar}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3">
                  <div className="text-[11px] font-medium text-[var(--ink-muted)]">{t.fxSnapshotLabel}</div>
                  <div className="mt-1 font-mono-num text-base font-bold text-[var(--accent-brass)]">
                    {metrics.fxRate}
                  </div>
                </div>
              </div>

              {/* Active Step Detail Card (animates cleanly via transform/opacity) */}
              <div
                key={`${activeStep}-${reportingCurrency}-${roleFocus}-${locale}`}
                className="login-stage-swap mt-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[var(--ink-primary)]">{activeStage.title}</span>
                  <span className="rounded bg-[var(--bg-surface)] px-2 py-0.5 font-mono-num text-[11px] font-semibold text-[var(--accent-brass)]">
                    {activeStage.badge}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-secondary)]">{activeStage.body}</p>
                <div className="mt-3 flex items-center justify-between border-t border-[var(--border-ledger)] pt-2.5 text-xs">
                  <span className="font-medium text-[var(--ink-muted)]">{activeStage.metricLabel}</span>
                  <span className="font-mono-num font-bold text-[var(--accent-emerald)]">
                    {activeStage.metricValue}
                  </span>
                </div>
                <div className="mt-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-[var(--ink-muted)]">
                    <span>{t.stepCycleTimerLabel}</span>
                    <span className="font-mono-num font-semibold text-[var(--accent-brass)]">
                      {remainingSeconds.toFixed(1)}s
                    </span>
                  </div>
                  <progress
                    className="promax-progress promax-progress--compact"
                    max={100}
                    value={cycleProgress}
                    aria-label={t.stepCycleTimerLabel}
                  />
                </div>
              </div>

              {/* Interactive Step Selector Pills */}
              <div className="mt-4 grid gap-2 sm:grid-cols-3">
                {steps.map((step) => {
                  const selected = step.index === activeStep;
                  return (
                    <button
                      key={step.index}
                      type="button"
                      aria-current={selected ? 'step' : undefined}
                      onClick={() => handleSelectStep(step.index)}
                      className={`login-interactive-card rounded-lg border px-3 py-2.5 text-start text-xs ${
                        selected
                          ? 'border-[var(--accent-brass)] bg-[var(--accent-brass-soft)] font-semibold text-[var(--ink-primary)] shadow-xs'
                          : 'border-[var(--border-ledger)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="truncate font-semibold">{step.title}</div>
                      <div className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">{step.badge}</div>
                    </button>
                  );
                })}
              </div>
            </ProMaxSurface>
          </section>

          {/* Right / End Interactive Start Login Form */}
          <section className="login-stagger-item lg:col-span-5" style={{ '--stagger': 3 } as React.CSSProperties}>
            <ProMaxSurface
              showRim
              className="promax-card login-ambient-float overflow-hidden rounded-2xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] shadow-md"
            >
              <div className="h-1.5 w-full bg-[var(--accent-brass)]" />
              <form onSubmit={handleSubmit} className="space-y-5 p-6 sm:p-7">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-[var(--ink-primary)]">
                    {t.loginFormTitle}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                    {t.loginFormSubtitle}
                  </p>
                </div>

                {/* Locale + Reporting Currency Selector Row */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <span className="block text-xs font-semibold text-[var(--ink-secondary)]">
                      {locale === 'ar' ? 'لغة العرض' : 'Workspace Language'}
                    </span>
                    <div className="mt-1.5 grid grid-cols-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-0.5 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => onSelectLocale('en')}
                        className={`rounded-md py-1.5 transition ${
                          locale === 'en'
                            ? 'bg-[var(--ink-primary)] text-white'
                            : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        EN (LTR)
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectLocale('ar')}
                        className={`rounded-md py-1.5 transition ${
                          locale === 'ar'
                            ? 'bg-[var(--ink-primary)] text-white'
                            : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        العربية
                      </button>
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-[var(--ink-secondary)]">
                      {t.reportingCurrency}
                    </span>
                    <div className="mt-1.5 grid grid-cols-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-0.5 font-mono-num text-xs font-semibold">
                      {(['EGP', 'USD', 'EUR'] as CurrencyCode[]).map((cur) => (
                        <button
                          key={cur}
                          type="button"
                          onClick={() => onSelectCurrency(cur)}
                          className={`rounded-md py-1.5 transition ${
                            reportingCurrency === cur
                              ? 'bg-[var(--ink-primary)] text-white'
                              : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {cur}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Governance Role Focus Picker */}
                <fieldset>
                  <legend className="text-xs font-semibold text-[var(--ink-secondary)]">
                    {t.loginRoleFocusLabel}
                  </legend>
                  <div className="mt-1.5 space-y-2">
                    {roleOptions.map(({ code, label, icon: Icon }) => {
                      const active = roleFocus === code;
                      return (
                        <label
                          key={code}
                          className={`login-interactive-card flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs ${
                            active
                              ? 'border-[var(--accent-brass)] bg-[var(--accent-brass-soft)] text-[var(--ink-primary)]'
                              : 'border-[var(--border-ledger)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 font-medium">
                            <input
                              type="radio"
                              name="governance-role-focus"
                              value={code}
                              checked={active}
                              onChange={() => {
                                setRoleFocus(code);
                                setActiveStep(2);
                              }}
                              className="sr-only"
                            />
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                active ? 'text-[var(--accent-brass)]' : 'text-[var(--ink-muted)]'
                              }`}
                            />
                            <span>{label}</span>
                          </span>
                          {active ? <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--accent-emerald)]" /> : null}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                {/* Pre-fill Organization / Hotel Group Names */}
                <div className="grid gap-3">
                  <div>
                    <label htmlFor="start-group-en" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                      {t.groupNameEnLabel}
                    </label>
                    <input
                      id="start-group-en"
                      type="text"
                      value={groupNameEn}
                      onChange={(e) => onChangeGroupNameEn(e.target.value)}
                      dir="ltr"
                      required
                      className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm text-[var(--ink-primary)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="start-group-ar" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                      {t.groupNameArLabel}
                    </label>
                    <input
                      id="start-group-ar"
                      type="text"
                      value={groupNameAr}
                      onChange={(e) => onChangeGroupNameAr(e.target.value)}
                      dir="rtl"
                      required
                      className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm text-[var(--ink-primary)]"
                    />
                  </div>
                </div>

                {standaloneLoginUrl ? (
                  <div
                    role="alert"
                    className="space-y-2 rounded-xl border border-amber-300 bg-[var(--accent-amber-soft)] p-3 text-xs text-[var(--accent-amber)]"
                  >
                    <p>{t.popupBlockedNotice}</p>
                    <a
                      href={standaloneLoginUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ink-primary)] px-3 py-1.5 font-semibold text-white"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {t.openInBrowser}
                    </a>
                  </div>
                ) : null}

                {authError ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-200 bg-[var(--accent-crimson-soft)] p-3 text-xs text-[var(--accent-crimson)]"
                  >
                    {authError}
                  </div>
                ) : null}

                {signingIn ? (
                  <LoadingTimerBar locale={locale} forceActive forceLabel={t.stageVerifyingSession} compact />
                ) : null}

                <button
                  type="submit"
                  disabled={signingIn}
                  className="login-interactive-btn inline-flex w-full items-center justify-center gap-2.5 rounded-xl bg-[var(--ink-primary)] px-4 py-3 text-sm font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
                >
                  <LogIn className="h-4 w-4 text-[#e5c27b]" aria-hidden="true" />
                  <span>{signingIn ? t.loginSubmitting : t.signInGoogle}</span>
                </button>

                <div className="flex items-start gap-2 border-t border-[var(--border-ledger)] pt-3 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-brass)]" aria-hidden="true" />
                  <span>{t.loginSecurityNote}</span>
                </div>
              </form>
            </ProMaxSurface>
          </section>
        </main>

        {/* Quiet Footer Formula Bar */}
        <footer className="login-stagger-item border-t border-[var(--border-ledger)] pt-3 text-center text-[11px] text-[var(--ink-muted)]" style={{ '--stagger': 4 } as React.CSSProperties}>
          {t.formulaLabel}
        </footer>
      </div>
    </ProMaxSurface>
  );
}
