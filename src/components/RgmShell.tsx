'use client';

import { Building2, Layers, LogIn, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/apiClient';
import { signInWithGooglePopup, signOutUser } from '@/lib/firebaseClient';
import { useRgmWorkspace } from '@/lib/useRgmWorkspace';
import { getMessages } from '@/shared/i18n';
import { resolveEffectivePermissions } from '@/shared/rolePackages';
import type { CurrencyCode, ImportType, LocaleCode, RoleCode } from '@/shared/types';
import { AppHeader, type TabKey } from './AppHeader';
import { CommandCenterView } from './CommandCenterView';
import { ConflictsRgmView } from './ConflictsRgmView';
import { GovernanceAuditView } from './GovernanceAuditView';
import { IngestionWebhooksView } from './IngestionWebhooksView';
import { PlaybooksView } from './PlaybooksView';
import { StartLoginView } from './StartLoginView';
import { LoadingTimerBar } from './ui/LoadingTimerBar';
import { ProMaxSurface } from './ui/ProMaxSurface';

export function RgmShell() {
  const {
    user,
    authReady,
    locale,
    setLocale,
    reportingCurrency,
    setReportingCurrency,
    selectedPropertyId,
    setSelectedPropertyId,
    workspace,
    summaries,
    conflicts,
    restrictionRequests,
    auditLogs,
    loadingWorkspace,
    workspaceError,
    loadWorkspaceAndReport,
    persistUserPrefs,
  } = useRgmWorkspace();

  const [activeTab, setActiveTab] = useState<TabKey>('command');
  const [standaloneLoginUrl, setStandaloneLoginUrl] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [groupNameEn, setGroupNameEn] = useState('Retal View Hotels & Resorts');
  const [groupNameAr, setGroupNameAr] = useState('مجموعة فنادق ومنتجعات ريتال فيو');

  const t = getMessages(locale);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
      document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
    }
  }, [locale]);

  const handleSignIn = async () => {
    setAuthError(null);
    setStandaloneLoginUrl(null);
    setSigningIn(true);
    try {
      const res = await signInWithGooglePopup();
      if (res.needsStandaloneBrowser) {
        setStandaloneLoginUrl(res.standaloneUrl);
      }
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : locale === 'ar'
            ? 'تعذر إتمام التحقق عبر Google.'
            : 'Unable to complete Google verification.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleToggleLocale = async () => {
    const next: LocaleCode = locale === 'en' ? 'ar' : 'en';
    setLocale(next);
    await persistUserPrefs(next, reportingCurrency);
  };

  const handleCurrencyChange = async (cur: CurrencyCode) => {
    setReportingCurrency(cur);
    await persistUserPrefs(locale, cur);
    if (user) await loadWorkspaceAndReport(cur);
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setBootstrapping(true);
    try {
      await apiRequest('/api/v1/tenancy/bootstrap', {
        method: 'POST',
        body: { nameEn: groupNameEn, nameAr: groupNameAr },
      });
      await loadWorkspaceAndReport();
    } finally {
      setBootstrapping(false);
    }
  };

  if (!authReady) {
    return (
      <ProMaxSurface className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] px-4 text-[var(--ink-primary)]">
        <div
          role="status"
          className="promax-card flex w-full max-w-sm flex-col items-center gap-3 rounded-2xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] px-8 py-7 text-center shadow-sm"
        >
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--ink-primary)] text-[#e5c27b]">
            <Layers className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="text-sm font-bold text-[var(--ink-primary)]">{t.brandTitle}</div>
          <p className="text-xs text-[var(--ink-muted)]">{t.authCheckingSession}</p>
          <LoadingTimerBar
            locale={locale}
            forceActive
            forceLabel={t.stageVerifyingSession}
            forcePercent={0}
            compact
            className="w-full text-start"
          />
        </div>
      </ProMaxSurface>
    );
  }

  if (!user) {
    return (
      <>
        <a href="#main-content" className="skip-link">
          {t.skipToContent}
        </a>
        <StartLoginView
          locale={locale}
          reportingCurrency={reportingCurrency}
          groupNameEn={groupNameEn}
          groupNameAr={groupNameAr}
          signingIn={signingIn}
          authError={authError}
          standaloneLoginUrl={standaloneLoginUrl}
          onSelectLocale={setLocale}
          onSelectCurrency={setReportingCurrency}
          onChangeGroupNameEn={setGroupNameEn}
          onChangeGroupNameAr={setGroupNameAr}
          onSignIn={handleSignIn}
        />
      </>
    );
  }

  const tenantId = workspace?.tenant?.id || '';
  const activeRole = workspace?.membership?.role || 'REGIONAL_GM';
  const effectivePermissions =
    workspace?.effectivePermissions || resolveEffectivePermissions(workspace?.membership);
  const pendingCount = restrictionRequests.filter((r) => r.status === 'PENDING_RGM').length;

  return (
    <ProMaxSurface className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <a href="#main-content" className="skip-link">
        {t.skipToContent}
      </a>

      <AppHeader
        locale={locale}
        reportingCurrency={reportingCurrency}
        activeTab={activeTab}
        pendingCount={pendingCount}
        authReady={authReady}
        user={user}
        tenant={workspace?.tenant}
        membership={workspace?.membership}
        effectivePermissions={effectivePermissions}
        onSelectCurrency={handleCurrencyChange}
        onToggleLocale={handleToggleLocale}
        onSelectTab={setActiveTab}
        onSignIn={handleSignIn}
        onSignOut={() => signOutUser()}
      />

      <div className="mx-auto w-full max-w-7xl px-4 pt-3 empty:hidden sm:px-6">
        <LoadingTimerBar
          locale={locale}
          forceActive={loadingWorkspace || bootstrapping}
          forceLabel={bootstrapping ? t.stageSyncingWorkspace : undefined}
        />
      </div>

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {workspaceError ? (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-[var(--accent-crimson-soft)] px-4 py-3 text-sm text-[var(--accent-crimson)]"
          >
            <div>
              <div className="font-bold">{t.accountSuspendedTitle}</div>
              <div className="text-xs">{workspaceError}</div>
            </div>
            <button
              type="button"
              onClick={() => signOutUser()}
              className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-[var(--accent-crimson)]"
            >
              {t.signOut}
            </button>
          </div>
        ) : null}

        {user && workspace && !workspace.initialized && !loadingWorkspace ? (
          <section className="mb-6 rounded-xl border border-[var(--accent-brass)] bg-[var(--bg-surface)] p-6">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]">
                <Sparkles className="h-5 w-5" />
              </span>
              <div className="flex-1">
                <h2 className="text-lg font-bold text-[var(--ink-primary)]">{t.bootstrapTitle}</h2>
                <p className="mt-1 text-sm text-[var(--ink-secondary)]">{t.bootstrapBody}</p>
                <form onSubmit={handleBootstrap} className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="grp-en" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                      {t.groupNameEnLabel}
                    </label>
                    <input
                      id="grp-en"
                      required
                      value={groupNameEn}
                      onChange={(e) => setGroupNameEn(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="grp-ar" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                      {t.groupNameArLabel}
                    </label>
                    <input
                      id="grp-ar"
                      required
                      value={groupNameAr}
                      onChange={(e) => setGroupNameAr(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={bootstrapping}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--ink-primary)] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
                    >
                      <Building2 className="h-4 w-4" />
                      {bootstrapping ? t.initializing : t.initializePortfolio}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </section>
        ) : null}

        {activeTab === 'command' ? (
          <CommandCenterView
            locale={locale}
            reportingCurrency={reportingCurrency}
            isAuthenticated={Boolean(user && workspace?.initialized)}
            summaries={summaries}
            selectedPropertyId={selectedPropertyId}
            onSelectProperty={setSelectedPropertyId}
            channels={workspace?.channels || []}
            pipelines={workspace?.pipelines || []}
            fxRates={workspace?.fxRates || []}
            onEvaluateAndPersist={async (payload) => {
              await apiRequest('/api/v1/conflicts/evaluate', { method: 'POST', tenantId, body: payload });
              await loadWorkspaceAndReport();
            }}
            onRequireSignIn={async () => {
              if (!user) await handleSignIn();
            }}
          />
        ) : null}

        {activeTab === 'conflicts' ? (
          user && workspace?.initialized ? (
            <ConflictsRgmView
              locale={locale}
              tenantId={tenantId}
              reportingCurrency={reportingCurrency}
              activeRole={activeRole}
              mfaEnrolled={Boolean(workspace.mfaEnrolled)}
              properties={workspace.properties || []}
              channels={workspace.channels || []}
              pipelines={workspace.pipelines || []}
              fxRates={workspace.fxRates || []}
              conflicts={conflicts}
              restrictionRequests={restrictionRequests}
              onRefresh={async () => loadWorkspaceAndReport()}
              onSubmitRestriction={async (payload) => {
                await apiRequest('/api/v1/channel-restrictions', { method: 'POST', tenantId, body: payload });
                await loadWorkspaceAndReport();
              }}
              onDecideRestriction={async (id, payload) => {
                await apiRequest(`/api/v1/channel-restrictions/${id}/decision`, {
                  method: 'POST',
                  tenantId,
                  body: payload,
                });
                await loadWorkspaceAndReport();
              }}
              onOverrideConflict={async (id, payload) => {
                await apiRequest(`/api/v1/conflicts/${id}/override`, {
                  method: 'POST',
                  tenantId,
                  body: payload,
                });
                await loadWorkspaceAndReport();
              }}
            />
          ) : (
            <div className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-8 text-center">
              <p className="text-sm text-[var(--ink-secondary)]">{t.signInConflictsHint}</p>
              {!user ? (
                <button
                  type="button"
                  onClick={handleSignIn}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[var(--ink-primary)] px-4 py-2 text-sm font-semibold text-white"
                >
                  <LogIn className="h-4 w-4" />
                  {t.signInGoogle}
                </button>
              ) : null}
            </div>
          )
        ) : null}

        {activeTab === 'playbooks' ? (
          user && workspace?.initialized ? (
            <PlaybooksView
              locale={locale}
              properties={workspace.properties || []}
              playbooks={workspace.playbooks || []}
              ratePlans={workspace.ratePlans || []}
              workflowRuns={workspace.workflowRuns || []}
              workflowStepLogs={workspace.workflowStepLogs || []}
              onLaunchPlaybook={async (pbId, body) => {
                await apiRequest(`/api/v1/workflows/playbooks/${pbId}/launch`, {
                  method: 'POST',
                  tenantId,
                  body,
                });
                await loadWorkspaceAndReport();
              }}
              onRunCutoffSweep={async () => {
                const res = await apiRequest<{ releasedPlans: string[]; expiredRestrictions: string[] }>(
                  '/api/v1/workflows/cutoff-sweep',
                  { method: 'POST', tenantId, body: {} }
                );
                await loadWorkspaceAndReport();
                return res;
              }}
            />
          ) : (
            <div className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--ink-secondary)]">
              {t.signInPlaybooksHint}
            </div>
          )
        ) : null}

        {activeTab === 'ingestion' ? (
          user && workspace?.initialized ? (
            <IngestionWebhooksView
              locale={locale}
              tenantId={tenantId}
              properties={workspace.properties || []}
              importBatches={workspace.importBatches || []}
              quarantineRows={workspace.quarantineRows || []}
              leads={workspace.leads || []}
              onImportBatch={async (type: ImportType, body) => {
                await apiRequest(`/api/v1/imports/${type}`, { method: 'POST', tenantId, body });
                await loadWorkspaceAndReport();
              }}
              onResolveQuarantine={async (rowId, status) => {
                await apiRequest(`/api/v1/imports/quarantine/${rowId}/resolve`, {
                  method: 'POST',
                  tenantId,
                  body: { status },
                });
                await loadWorkspaceAndReport();
              }}
              onTestSignWebhook={async (payload) =>
                apiRequest('/api/v1/webhooks/test-sign', { method: 'POST', tenantId, body: payload })
              }
              onRefresh={async () => loadWorkspaceAndReport()}
            />
          ) : (
            <div className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--ink-secondary)]">
              {t.signInIngestionHint}
            </div>
          )
        ) : null}

        {activeTab === 'governance' ? (
          user && workspace?.initialized ? (
            <GovernanceAuditView
              locale={locale}
              activeRole={activeRole}
              currentUid={user.uid}
              ownerUid={workspace.tenant?.ownerUid || ''}
              isTenantOwner={workspace.tenant?.ownerUid === user.uid}
              effectivePermissions={effectivePermissions}
              properties={workspace.properties || []}
              rolePackages={workspace.rolePackages || []}
              memberships={workspace.memberships || []}
              mailSyncConfig={workspace.mailSyncConfig}
              mailNotifications={workspace.mailNotifications || []}
              fxRates={workspace.fxRates || []}
              auditLogs={auditLogs}
              onSwitchSandboxRole={async (role: RoleCode) => {
                await apiRequest('/api/v1/tenancy/members/self-role', {
                  method: 'POST',
                  tenantId,
                  body: { role },
                });
                await loadWorkspaceAndReport();
              }}
              onSaveRolePackage={async (payload) => {
                await apiRequest('/api/v1/tenancy/role-packages', {
                  method: 'POST',
                  tenantId,
                  body: payload,
                });
                await loadWorkspaceAndReport();
              }}
              onCreateMemberAccount={async (payload) => {
                await apiRequest('/api/v1/tenancy/members', {
                  method: 'POST',
                  tenantId,
                  body: payload,
                });
                await loadWorkspaceAndReport();
              }}
              onUpdateMemberAccount={async (memberId, payload) => {
                await apiRequest(`/api/v1/tenancy/members/${memberId}`, {
                  method: 'PATCH',
                  tenantId,
                  body: payload,
                });
                await loadWorkspaceAndReport();
              }}
              onDeleteMemberAccount={async (memberId) => {
                await apiRequest(`/api/v1/tenancy/members/${memberId}`, {
                  method: 'DELETE',
                  tenantId,
                });
                await loadWorkspaceAndReport();
              }}
              onAuthenticateMail={async (payload) => {
                await apiRequest('/api/v1/mail-sync/authenticate', {
                  method: 'POST',
                  tenantId,
                  body: payload,
                });
                await loadWorkspaceAndReport();
              }}
              onSyncOfficialDomain={async (testRecipientEmail) => {
                const res = await apiRequest<{
                  matchedOfficialCount: number;
                  imapStats: { totalMessages: number; unseenMessages: number } | null;
                }>('/api/v1/mail-sync/sync-now', {
                  method: 'POST',
                  tenantId,
                  body: testRecipientEmail ? { testRecipientEmail } : {},
                });
                await loadWorkspaceAndReport();
                return res;
              }}
              onUpdateFxRate={async (payload) => {
                await apiRequest('/api/v1/fx-rates', { method: 'POST', tenantId, body: payload });
                await loadWorkspaceAndReport();
              }}
              onCreateProperty={async (payload) => {
                await apiRequest('/api/v1/tenancy/properties', { method: 'POST', tenantId, body: payload });
                await loadWorkspaceAndReport();
              }}
            />
          ) : (
            <div className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--ink-secondary)]">
              {t.signInGovernanceHint}
            </div>
          )
        ) : null}
      </main>
    </ProMaxSurface>
  );
}
