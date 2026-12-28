'use client';

import { CheckCircle2, Eye, EyeOff, KeyRound, MailCheck, RefreshCw, Send, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { resolveDefaultMailSettings } from '@/shared/domainDefaults';
import { getMessages } from '@/shared/i18n';
import type { LocaleCode, MailNotificationLog, MailSyncConfigPublic, RolePackage } from '@/shared/types';
import { LoadingTimerBar } from '../ui/LoadingTimerBar';
import { StatusBadge } from '../ui/StatusBadge';

export interface OfficialMailAuthCardProps {
  locale: LocaleCode;
  rolePackages: RolePackage[];
  mailSyncConfig?: MailSyncConfigPublic;
  mailNotifications: MailNotificationLog[];
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onFeedback: (banner: { kind: 'ok' | 'err'; text: string } | null) => void;
  onDomainChange?: (domain: string) => void;
  onAuthenticateMail: (payload: Record<string, unknown>) => Promise<void>;
  onSyncOfficialDomain: (testRecipientEmail?: string) => Promise<{
    matchedOfficialCount: number;
    imapStats: { totalMessages: number; unseenMessages: number } | null;
  }>;
}

export function OfficialMailAuthCard({
  locale,
  rolePackages,
  mailSyncConfig,
  mailNotifications,
  busy,
  onBusyChange,
  onFeedback,
  onDomainChange,
  onAuthenticateMail,
  onSyncOfficialDomain,
}: OfficialMailAuthCardProps) {
  const t = getMessages(locale);

  const initialMailDefaults = resolveDefaultMailSettings(mailSyncConfig?.officialDomain);
  const [officialDomain, setOfficialDomain] = useState(
    mailSyncConfig?.officialDomain || initialMailDefaults.officialDomain
  );
  const [senderEmail, setSenderEmail] = useState(
    mailSyncConfig?.senderEmail || initialMailDefaults.senderEmail
  );
  const [senderName, setSenderName] = useState(mailSyncConfig?.senderName || 'RGM Command Deck');
  const [smtpHost, setSmtpHost] = useState(mailSyncConfig?.smtpHost || initialMailDefaults.smtpHost);
  const [smtpPort, setSmtpPort] = useState(mailSyncConfig?.smtpPort || initialMailDefaults.smtpPort);
  const [smtpSecure, setSmtpSecure] = useState(
    mailSyncConfig?.smtpSecure ?? initialMailDefaults.smtpSecure
  );
  const [imapHost, setImapHost] = useState(mailSyncConfig?.imapHost || initialMailDefaults.imapHost);
  const [imapPort, setImapPort] = useState(mailSyncConfig?.imapPort || initialMailDefaults.imapPort);
  const [imapSecure, setImapSecure] = useState(
    mailSyncConfig?.imapSecure ?? initialMailDefaults.imapSecure
  );
  const [authUsername, setAuthUsername] = useState(
    mailSyncConfig?.authUsername || initialMailDefaults.authUsername
  );
  const [mailPassword, setMailPassword] = useState('');
  const [showMailPassword, setShowMailPassword] = useState(false);
  const [useEnvSecret, setUseEnvSecret] = useState(false);
  const [verifyImap, setVerifyImap] = useState(mailSyncConfig?.verifyImap ?? true);
  const [domainAutoJoinEnabled, setDomainAutoJoinEnabled] = useState(
    mailSyncConfig?.domainAutoJoinEnabled ?? false
  );
  const [defaultAutoJoinPackageId, setDefaultAutoJoinPackageId] = useState(
    mailSyncConfig?.defaultAutoJoinPackageId || rolePackages.find((p) => p.key === 'SALES_MANAGER')?.id || ''
  );
  const [notifyOnAccountCreated, setNotifyOnAccountCreated] = useState(
    mailSyncConfig?.notifyOnAccountCreated ?? true
  );
  const [notifyOnPendingRgm, setNotifyOnPendingRgm] = useState(mailSyncConfig?.notifyOnPendingRgm ?? true);
  const [notifyOnRgmDecision, setNotifyOnRgmDecision] = useState(
    mailSyncConfig?.notifyOnRgmDecision ?? true
  );
  const [notifyOnGuardrailPause, setNotifyOnGuardrailPause] = useState(
    mailSyncConfig?.notifyOnGuardrailPause ?? true
  );
  const [testRecipientEmail, setTestRecipientEmail] = useState('');
  const [mailOpBusy, setMailOpBusy] = useState(false);

  useEffect(() => {
    if (!mailSyncConfig) return;
    setOfficialDomain(mailSyncConfig.officialDomain);
    setSenderEmail(mailSyncConfig.senderEmail);
    setSenderName(mailSyncConfig.senderName);
    setSmtpHost(mailSyncConfig.smtpHost);
    setSmtpPort(mailSyncConfig.smtpPort);
    setSmtpSecure(mailSyncConfig.smtpSecure);
    setImapHost(mailSyncConfig.imapHost);
    setImapPort(mailSyncConfig.imapPort);
    setImapSecure(mailSyncConfig.imapSecure);
    setAuthUsername(mailSyncConfig.authUsername);
    setVerifyImap(mailSyncConfig.verifyImap ?? true);
    setDomainAutoJoinEnabled(mailSyncConfig.domainAutoJoinEnabled);
    setDefaultAutoJoinPackageId(mailSyncConfig.defaultAutoJoinPackageId);
    setNotifyOnAccountCreated(mailSyncConfig.notifyOnAccountCreated);
    setNotifyOnPendingRgm(mailSyncConfig.notifyOnPendingRgm);
    setNotifyOnRgmDecision(mailSyncConfig.notifyOnRgmDecision);
    setNotifyOnGuardrailPause(mailSyncConfig.notifyOnGuardrailPause);
    onDomainChange?.(mailSyncConfig.officialDomain);
  }, [mailSyncConfig, onDomainChange]);

  const buildMailPayload = (verifyConnection: boolean) => {
    const numericSmtpPort = Number(smtpPort);
    const normalizedSmtpSecure = numericSmtpPort === 465 ? true : numericSmtpPort === 587 ? false : smtpSecure;
    return {
      officialDomain: officialDomain.trim().toLowerCase().replace(/^@/, ''),
      senderEmail: senderEmail.trim().toLowerCase(),
      senderName: senderName.trim(),
      smtpHost: smtpHost.trim(),
      smtpPort: numericSmtpPort,
      smtpSecure: normalizedSmtpSecure,
      imapHost: imapHost.trim(),
      imapPort: Number(imapPort),
      imapSecure,
      authUsername: authUsername.trim(),
      password: mailPassword.length > 0 ? mailPassword : undefined,
      useEnvSecret,
      verifyImap,
      domainAutoJoinEnabled,
      defaultAutoJoinPackageId,
      notifyOnAccountCreated,
      notifyOnPendingRgm,
      notifyOnRgmDecision,
      notifyOnGuardrailPause,
      verifyConnection,
    };
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMailOpBusy(true);
    onBusyChange(true);
    onFeedback(null);
    try {
      await onAuthenticateMail(buildMailPayload(true));
      setMailPassword('');
      onFeedback({
        kind: 'ok',
        text:
          locale === 'ar'
            ? verifyImap
              ? 'تم توثيق SMTP و IMAPS وحفظ سياسة المزامنة الرسمية بنجاح.'
              : 'تم توثيق إرسال SMTP وحفظ سياسة المزامنة الرسمية بنجاح.'
            : verifyImap
              ? 'Authenticated SMTP + IMAPS and saved official domain auto-sync policy.'
              : 'Authenticated SMTP outbound transport and saved official domain auto-sync policy.',
      });
    } catch (err) {
      onFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setMailOpBusy(false);
      onBusyChange(false);
    }
  };

  const handleSavePolicyOnly = async () => {
    setMailOpBusy(true);
    onBusyChange(true);
    onFeedback(null);
    try {
      await onAuthenticateMail(buildMailPayload(false));
      onFeedback({
        kind: 'ok',
        text:
          locale === 'ar'
            ? 'تم حفظ سياسة مزامنة النطاق وإشعارات البريد دون إعادة توثيق كلمة المرور.'
            : 'Saved official domain auto-sync and notification preferences.',
      });
    } catch (err) {
      onFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setMailOpBusy(false);
      onBusyChange(false);
    }
  };

  const handleSyncNow = async () => {
    setMailOpBusy(true);
    onBusyChange(true);
    onFeedback(null);
    try {
      const res = await onSyncOfficialDomain(testRecipientEmail.trim() || undefined);
      onFeedback({
        kind: 'ok',
        text:
          locale === 'ar'
            ? `اكتملت المزامنة: ${res.matchedOfficialCount} حساب رسمي${res.imapStats ? ` • البريد: ${res.imapStats.totalMessages} (${res.imapStats.unseenMessages} غير مقروء)` : ''}.`
            : `Synced @${officialDomain}: ${res.matchedOfficialCount} official accounts${res.imapStats ? ` • IMAPS INBOX: ${res.imapStats.totalMessages} (${res.imapStats.unseenMessages} unseen)` : ''}.`,
      });
    } catch (err) {
      onFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setMailOpBusy(false);
      onBusyChange(false);
    }
  };

  return (
    <section className="promax-card rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-ledger)] pb-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]">
            <MailCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-[var(--ink-primary)]">{t.mailAuthTitle}</h2>
            <p className="text-xs text-[var(--ink-muted)]">{t.mailAuthSubtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <StatusBadge
            tone={
              mailSyncConfig?.authStatus === 'VERIFIED'
                ? 'emerald'
                : mailSyncConfig?.authStatus === 'AUTH_ERROR'
                  ? 'crimson'
                  : 'amber'
            }
          >
            {mailSyncConfig?.authStatus === 'VERIFIED' ? (
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> VERIFIED
              </span>
            ) : mailSyncConfig?.authStatus === 'AUTH_ERROR' ? (
              <span className="inline-flex items-center gap-1">
                <ShieldAlert className="h-3 w-3" aria-hidden="true" /> AUTH_ERROR
              </span>
            ) : (
              'UNCONFIGURED'
            )}
          </StatusBadge>
          {typeof mailSyncConfig?.lastImapMessagesCount === 'number' ? (
            <span className="rounded-md border border-[var(--border-ledger)] bg-[var(--bg-canvas)] px-2.5 py-1 font-mono-num">
              INBOX: {mailSyncConfig.lastImapMessagesCount} ({mailSyncConfig.lastImapUnseenCount ?? 0} unseen)
            </span>
          ) : null}
        </div>
      </div>

      <form onSubmit={handleAuthSubmit} className="mt-4 space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="mail-dom" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.officialDomainLabel}
            </label>
            <input
              id="mail-dom"
              required
              value={officialDomain}
              onChange={(e) => {
                setOfficialDomain(e.target.value);
                onDomainChange?.(e.target.value);
              }}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-xs"
            />
          </div>
          <div>
            <label htmlFor="mail-sender" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.senderEmailLabel}
            </label>
            <input
              id="mail-sender"
              type="email"
              required
              value={senderEmail}
              onChange={(e) => setSenderEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-xs"
            />
          </div>
          <div>
            <label htmlFor="mail-sname" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.senderNameLabel}
            </label>
            <input
              id="mail-sname"
              required
              value={senderName}
              onChange={(e) => setSenderName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor="smtp-host" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.smtpHostLabel}
            </label>
            <input
              id="smtp-host"
              required
              value={smtpHost}
              onChange={(e) => setSmtpHost(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-xs"
            />
          </div>
          <div>
            <label htmlFor="smtp-port" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.smtpPortLabel}
            </label>
            <div className="flex gap-1.5">
              <input
                id="smtp-port"
                type="number"
                required
                value={smtpPort}
                onChange={(e) => {
                  const nextPort = Number(e.target.value);
                  setSmtpPort(nextPort);
                  if (nextPort === 465) setSmtpSecure(true);
                  else if (nextPort === 587) setSmtpSecure(false);
                }}
                className="mt-1 w-20 rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 font-mono-num text-xs"
              />
              <select
                aria-label="SMTP Security"
                value={smtpSecure && smtpPort !== 587 ? '465' : '587'}
                onChange={(e) => {
                  if (e.target.value === '465') {
                    setSmtpPort(465);
                    setSmtpSecure(true);
                  } else {
                    setSmtpPort(587);
                    setSmtpSecure(false);
                  }
                }}
                className="mt-1 min-w-0 flex-1 rounded-lg border border-[var(--border-strong)] bg-white px-2 py-2 text-[11px] font-medium"
              >
                <option value="465">{t.smtpSecurityTlsLabel}</option>
                <option value="587">{t.smtpSecurityStarttlsLabel}</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="imap-host" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.imapHostLabel}
            </label>
            <input
              id="imap-host"
              required
              value={imapHost}
              onChange={(e) => setImapHost(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-xs"
            />
          </div>
          <div>
            <label htmlFor="imap-port" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.imapPortLabel}
            </label>
            <input
              id="imap-port"
              type="number"
              required
              value={imapPort}
              onChange={(e) => {
                const nextPort = Number(e.target.value);
                setImapPort(nextPort);
                if (nextPort === 993) setImapSecure(true);
                else if (nextPort === 143) setImapSecure(false);
              }}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-xs"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="mail-user" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.authUsernameLabel}
            </label>
            <input
              id="mail-user"
              required
              value={authUsername}
              onChange={(e) => setAuthUsername(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-xs"
            />
          </div>
          <div>
            <label htmlFor="mail-pass" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.mailPasswordLabel}
            </label>
            <div className="relative mt-1">
              <input
                id="mail-pass"
                type={showMailPassword ? 'text' : 'password'}
                autoComplete="off"
                placeholder={
                  mailSyncConfig?.hasSavedCredentials
                    ? t.mailPasswordSavedPlaceholder
                    : 'SMTP / IMAP password'
                }
                value={mailPassword}
                onChange={(e) => setMailPassword(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 pe-16 font-mono-num text-xs"
              />
              <button
                type="button"
                onClick={() => setShowMailPassword((prev) => !prev)}
                className="absolute inset-y-1 end-1 inline-flex items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                {showMailPassword ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{showMailPassword ? t.hidePasswordLabel : t.showPasswordLabel}</span>
              </button>
            </div>
          </div>
        </div>

        {mailSyncConfig?.authStatus === 'AUTH_ERROR' && mailSyncConfig.lastError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
          >
            <p className="font-semibold">MAIL_AUTH_FAILED</p>
            <p className="mt-0.5 break-words font-mono-num text-[11px]">{mailSyncConfig.lastError}</p>
          </div>
        ) : null}

        {/* Domain Auto-Sync & Notification Policy Checkboxes */}
        <div className="grid gap-3 rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-4 sm:grid-cols-2">
          <div className="space-y-2.5 text-xs">
            <label className="flex cursor-pointer items-center gap-2 font-semibold text-[var(--ink-primary)]">
              <input
                type="checkbox"
                checked={domainAutoJoinEnabled}
                onChange={(e) => setDomainAutoJoinEnabled(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent-brass)]"
              />
              {t.domainAutoJoinLabel}
            </label>
            <div>
              <label
                htmlFor="autojoin-pkg"
                className="block text-[11px] font-medium text-[var(--ink-secondary)]"
              >
                {t.defaultAutoJoinPackageLabel}
              </label>
              <select
                id="autojoin-pkg"
                value={defaultAutoJoinPackageId}
                onChange={(e) => setDefaultAutoJoinPackageId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-xs"
              >
                {rolePackages
                  .filter((p) => !p.isSuperAdmin)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {locale === 'ar' ? p.nameAr : p.nameEn}
                    </option>
                  ))}
              </select>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[var(--ink-secondary)]">
              <input
                type="checkbox"
                checked={verifyImap}
                onChange={(e) => setVerifyImap(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent-brass)]"
              />
              {t.verifyImapCheckboxLabel}
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[var(--ink-muted)]">
              <input
                type="checkbox"
                checked={useEnvSecret}
                onChange={(e) => setUseEnvSecret(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent-brass)]"
              />
              {t.useEnvSecretLabel}
            </label>
          </div>

          <div className="space-y-2 text-xs text-[var(--ink-secondary)]">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={notifyOnAccountCreated}
                onChange={(e) => setNotifyOnAccountCreated(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent-brass)]"
              />
              {t.notifyAccountCreatedLabel}
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={notifyOnPendingRgm}
                onChange={(e) => setNotifyOnPendingRgm(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent-brass)]"
              />
              {t.notifyPendingRgmLabel}
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={notifyOnRgmDecision}
                onChange={(e) => setNotifyOnRgmDecision(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent-brass)]"
              />
              {t.notifyRgmDecisionLabel}
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={notifyOnGuardrailPause}
                onChange={(e) => setNotifyOnGuardrailPause(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent-brass)]"
              />
              {t.notifyGuardrailPauseLabel}
            </label>
          </div>
        </div>

        {mailOpBusy ? (
          <LoadingTimerBar locale={locale} forceActive forceLabel={t.stageAuthenticatingMail} compact />
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={busy}
              className="login-interactive-btn inline-flex items-center gap-2 rounded-lg bg-[var(--ink-primary)] px-4 py-2 text-xs font-semibold text-white"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#e5c27b]" aria-hidden="true" />
              {t.authenticateMailBtn}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSavePolicyOnly}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-white px-3.5 py-2 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
            >
              {t.savePolicyOnlyBtn}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Test recipient email"
              type="email"
              placeholder={t.testRecipientPlaceholder}
              value={testRecipientEmail}
              onChange={(e) => setTestRecipientEmail(e.target.value)}
              className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 font-mono-num text-xs"
            />
            <button
              type="button"
              disabled={busy}
              onClick={handleSyncNow}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
            >
              {testRecipientEmail.trim() ? (
                <Send className="h-3.5 w-3.5 text-[var(--accent-brass)]" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 text-[var(--accent-brass)]" aria-hidden="true" />
              )}
              {t.syncDomainBtn}
            </button>
          </div>
        </div>
      </form>

      {/* Official Notification Dispatch Log */}
      <div className="mt-5">
        <h3 className="text-sm font-bold text-[var(--ink-primary)]">{t.mailDispatchLogTitle}</h3>
        <div className="mt-2 space-y-2">
          {mailNotifications.length === 0 ? (
            <p className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] px-3 py-2.5 text-xs text-[var(--ink-muted)]">
              {t.noMailLogsYet}
            </p>
          ) : (
            mailNotifications.slice(0, 10).map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      tone={
                        log.status === 'SENT'
                          ? 'emerald'
                          : log.status === 'FAILED'
                            ? 'crimson'
                            : 'amber'
                      }
                    >
                      {log.status}
                    </StatusBadge>
                    <span className="font-mono-num font-semibold text-[var(--ink-primary)]">
                      {log.eventType}
                    </span>
                    <span className="text-[var(--ink-secondary)]">{log.subject}</span>
                  </div>
                  <div className="mt-0.5 font-mono-num text-[11px] text-[var(--ink-muted)]">
                    To: {log.recipientEmails.join(', ')}
                    {log.errorDetail ? ` • ${log.errorDetail}` : ''}
                  </div>
                </div>
                <time className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                  {log.createdAt.replace('T', ' ').slice(0, 19)}
                </time>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
