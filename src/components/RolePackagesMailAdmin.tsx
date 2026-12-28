'use client';

import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  MailCheck,
  Plus,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { resolveDefaultMailSettings } from '@/shared/domainDefaults';
import { getMessages } from '@/shared/i18n';
import type {
  LocaleCode,
  MailNotificationLog,
  MailSyncConfigPublic,
  Membership,
  Property,
  RoleCode,
  RolePackage,
  RolePermissions,
} from '@/shared/types';
import { StatusBadge } from './ui/StatusBadge';

interface RolePackagesMailAdminProps {
  locale: LocaleCode;
  properties: Property[];
  rolePackages: RolePackage[];
  memberships: Membership[];
  mailSyncConfig?: MailSyncConfigPublic;
  mailNotifications: MailNotificationLog[];
  currentUid: string;
  ownerUid: string;
  onSaveRolePackage: (payload: {
    key: string;
    baseRole: Exclude<RoleCode, 'REGIONAL_GM'>;
    nameEn: string;
    nameAr: string;
    descriptionEn: string;
    descriptionAr: string;
    permissions: Partial<RolePermissions>;
  }) => Promise<void>;
  onCreateMemberAccount: (payload: {
    email: string;
    displayName: string;
    rolePackageId: string;
    propertyIds: string[];
    sendNotification: boolean;
  }) => Promise<void>;
  onUpdateMemberAccount: (
    memberId: string,
    payload: {
      rolePackageId?: string;
      propertyIds?: string[];
      status?: 'ACTIVE' | 'SUSPENDED';
    }
  ) => Promise<void>;
  onDeleteMemberAccount: (memberId: string) => Promise<void>;
  onAuthenticateMail: (payload: Record<string, unknown>) => Promise<void>;
  onSyncOfficialDomain: (testRecipientEmail?: string) => Promise<{
    matchedOfficialCount: number;
    imapStats: { totalMessages: number; unseenMessages: number } | null;
  }>;
}

const CUSTOMIZABLE_PERMISSIONS: Array<{ key: keyof RolePermissions; labelEn: string; labelAr: string }> = [
  { key: 'canEvaluateRates', labelEn: 'Rate Simulator & Conflicts', labelAr: 'محاكي الأسعار والنزاعات' },
  { key: 'canSubmitRestrictions', labelEn: 'Submit PENDING_RGM Holds', labelAr: 'رفع طلبات تقييد القنوات' },
  { key: 'canLaunchPlaybooks', labelEn: 'Run Market Playbooks', labelAr: 'تشغيل خطط التوسع' },
  { key: 'canImportData', labelEn: 'CSV / Excel Ingestion', labelAr: 'استيراد ملفات CSV/Excel' },
  { key: 'canManageWebhooks', labelEn: 'Inbound Webhooks', labelAr: 'وحدة الويب هوك' },
  { key: 'canManageFxRates', labelEn: 'Update FX Snapshots', labelAr: 'تحديث أسعار الصرف' },
  { key: 'canManageProperties', labelEn: 'Add Hotel Properties', labelAr: 'إضافة الفنادق' },
  { key: 'canViewAuditLog', labelEn: 'View Audit Trail', labelAr: 'عرض سجل التدقيق' },
];

export function RolePackagesMailAdmin({
  locale,
  properties,
  rolePackages,
  memberships,
  mailSyncConfig,
  mailNotifications,
  currentUid,
  ownerUid,
  onSaveRolePackage,
  onCreateMemberAccount,
  onUpdateMemberAccount,
  onDeleteMemberAccount,
  onAuthenticateMail,
  onSyncOfficialDomain,
}: RolePackagesMailAdminProps) {
  const t = getMessages(locale);

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Create Account state
  const [memberEmail, setMemberEmail] = useState('');
  const [memberName, setMemberName] = useState('');
  const [memberPkgId, setMemberPkgId] = useState(
    rolePackages.find((p) => p.key === 'HOTEL_GM')?.id || rolePackages[0]?.id || ''
  );
  const [memberPropIds, setMemberPropIds] = useState<string[]>([]);
  const [sendInviteMail, setSendInviteMail] = useState(true);

  // Custom Package Builder state
  const [showBuilder, setShowBuilder] = useState(false);
  const [pkgKey, setPkgKey] = useState('REVENUE_ANALYST');
  const [pkgBaseRole, setPkgBaseRole] = useState<Exclude<RoleCode, 'REGIONAL_GM'>>('SALES_MANAGER');
  const [pkgNameEn, setPkgNameEn] = useState('Revenue Analyst Package');
  const [pkgNameAr, setPkgNameAr] = useState('حزمة محلل الإيرادات');
  const [pkgDescEn, setPkgDescEn] = useState('Evaluates displacement math, runs playbooks, and audits metrics.');
  const [pkgDescAr, setPkgDescAr] = useState('تقييم الإزاحة وتشغيل الخطط ومراجعة التقارير.');
  const [pkgPerms, setPkgPerms] = useState<Record<string, boolean>>({
    canViewCommandCenter: true,
    canEvaluateRates: true,
    canSubmitRestrictions: false,
    canLaunchPlaybooks: true,
    canImportData: true,
    canManageWebhooks: false,
    canManageFxRates: false,
    canManageProperties: false,
    canViewAuditLog: true,
  });

  // Official Mail Auth & Domain Sync form state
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

  useEffect(() => {
    const fallbackPkg = rolePackages.find((p) => p.key === 'HOTEL_GM') || rolePackages[0];
    if (fallbackPkg && !rolePackages.some((p) => p.id === memberPkgId)) {
      setMemberPkgId(fallbackPkg.id);
    }
  }, [rolePackages, memberPkgId]);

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
  }, [mailSyncConfig]);

  const selectedCreatePkg = rolePackages.find((p) => p.id === memberPkgId);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      await onCreateMemberAccount({
        email: memberEmail.trim(),
        displayName: memberName.trim(),
        rolePackageId: memberPkgId,
        propertyIds: selectedCreatePkg?.isSuperAdmin ? [] : memberPropIds,
        sendNotification: sendInviteMail,
      });
      setMemberEmail('');
      setMemberName('');
      setMemberPropIds([]);
      setBanner({
        kind: 'ok',
        text:
          locale === 'ar'
            ? 'تم إنشاء الحساب وربطه بحزمة الأدوار وإرسال الإشعار.'
            : 'Created team role account and queued official notification.',
      });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCustomPackage = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      await onSaveRolePackage({
        key: pkgKey,
        baseRole: pkgBaseRole,
        nameEn: pkgNameEn,
        nameAr: pkgNameAr,
        descriptionEn: pkgDescEn,
        descriptionAr: pkgDescAr,
        permissions: pkgPerms,
      });
      setShowBuilder(false);
      setBanner({
        kind: 'ok',
        text:
          locale === 'ar'
            ? 'تم حفظ حزمة الأدوار المخصصة بنجاح.'
            : 'Saved custom role package under REGIONAL_GM Super Admin.',
      });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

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
    setBusy(true);
    setBanner(null);
    try {
      await onAuthenticateMail(buildMailPayload(true));
      setMailPassword('');
      setBanner({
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
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleSavePolicyOnly = async () => {
    setBusy(true);
    setBanner(null);
    try {
      await onAuthenticateMail(buildMailPayload(false));
      setBanner({
        kind: 'ok',
        text:
          locale === 'ar'
            ? 'تم حفظ سياسة مزامنة النطاق وإشعارات البريد دون إعادة توثيق كلمة المرور.'
            : 'Saved official domain auto-sync and notification preferences.',
      });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await onSyncOfficialDomain(testRecipientEmail.trim() || undefined);
      setBanner({
        kind: 'ok',
        text:
          locale === 'ar'
            ? `اكتملت المزامنة: ${res.matchedOfficialCount} حساب رسمي${res.imapStats ? ` • البريد: ${res.imapStats.totalMessages} (${res.imapStats.unseenMessages} غير مقروء)` : ''}.`
            : `Synced @${officialDomain}: ${res.matchedOfficialCount} official accounts${res.imapStats ? ` • IMAPS INBOX: ${res.imapStats.totalMessages} (${res.imapStats.unseenMessages} unseen)` : ''}.`,
      });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {banner ? (
        <div
          role={banner.kind === 'err' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-sm ${
            banner.kind === 'ok'
              ? 'border-emerald-200 bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
              : 'border-red-200 bg-[var(--accent-crimson-soft)] text-[var(--accent-crimson)]'
          }`}
        >
          {banner.text}
        </div>
      ) : null}

      {/* Section 1: Role Packages & Team Account Provisioning */}
      <section className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-ledger)] pb-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]">
              <Shield className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-[var(--ink-primary)]">{t.rolePackagesTitle}</h2>
              <p className="text-xs text-[var(--ink-muted)]">{t.rolePackagesSubtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowBuilder((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
          >
            <Plus className="h-3.5 w-3.5 text-[var(--accent-brass)]" />
            {t.customPackageBuilderTitle}
          </button>
        </div>

        {/* Role Packages Overview Grid */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {rolePackages.map((pkg) => (
            <div
              key={pkg.id}
              className={`rounded-xl border p-3.5 text-xs ${
                pkg.isSuperAdmin
                  ? 'border-[var(--accent-brass)] bg-[var(--accent-brass-soft)]'
                  : 'border-[var(--border-ledger)] bg-[var(--bg-canvas)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--ink-primary)]">
                  {locale === 'ar' ? pkg.nameAr : pkg.nameEn}
                </span>
                <StatusBadge tone={pkg.isSuperAdmin ? 'brass' : 'neutral'}>{pkg.baseRole}</StatusBadge>
              </div>
              <p className="mt-1.5 leading-relaxed text-[var(--ink-secondary)]">
                {locale === 'ar' ? pkg.descriptionAr : pkg.descriptionEn}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-1">
                {CUSTOMIZABLE_PERMISSIONS.filter((p) => pkg.permissions[p.key]).map((p) => (
                  <span
                    key={p.key}
                    className="rounded border border-[var(--border-ledger)] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]"
                  >
                    {locale === 'ar' ? p.labelAr : p.labelEn}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Optional Custom Role Package Builder */}
        {showBuilder ? (
          <form
            onSubmit={handleSaveCustomPackage}
            className="mt-4 space-y-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--ink-primary)]">{t.customPackageBuilderTitle}</h3>
              <span className="text-[11px] text-[var(--ink-muted)]">{t.superAdminReservedNote}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <div>
                <label htmlFor="pkg-key" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                  {t.packageKeyLabel}
                </label>
                <input
                  id="pkg-key"
                  required
                  value={pkgKey}
                  onChange={(e) => setPkgKey(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 font-mono-num text-xs"
                />
              </div>
              <div>
                <label htmlFor="pkg-base" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                  {t.baseRoleTierLabel}
                </label>
                <select
                  id="pkg-base"
                  value={pkgBaseRole}
                  onChange={(e) => setPkgBaseRole(e.target.value as Exclude<RoleCode, 'REGIONAL_GM'>)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs"
                >
                  <option value="HOTEL_GM">HOTEL_GM</option>
                  <option value="SALES_MANAGER">SALES_MANAGER</option>
                  <option value="MARKETING_USER">MARKETING_USER</option>
                </select>
              </div>
              <div>
                <label htmlFor="pkg-en" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                  {t.packageNameEnLabel}
                </label>
                <input
                  id="pkg-en"
                  required
                  value={pkgNameEn}
                  onChange={(e) => setPkgNameEn(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label htmlFor="pkg-ar" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                  {t.packageNameArLabel}
                </label>
                <input
                  id="pkg-ar"
                  required
                  value={pkgNameAr}
                  onChange={(e) => setPkgNameAr(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                aria-label="Description EN"
                value={pkgDescEn}
                onChange={(e) => setPkgDescEn(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs"
              />
              <input
                aria-label="Description AR"
                value={pkgDescAr}
                onChange={(e) => setPkgDescAr(e.target.value)}
                dir="rtl"
                className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs"
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-4">
              {CUSTOMIZABLE_PERMISSIONS.map((perm) => (
                <label
                  key={perm.key}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-ledger)] bg-white px-2.5 py-2 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(pkgPerms[perm.key])}
                    onChange={(e) =>
                      setPkgPerms((prev) => ({ ...prev, [perm.key]: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 accent-[var(--accent-brass)]"
                  />
                  <span>{locale === 'ar' ? perm.labelAr : perm.labelEn}</span>
                </label>
              ))}
            </div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[var(--ink-primary)] px-4 py-2 text-xs font-semibold text-white"
            >
              {t.savePackageBtn}
            </button>
          </form>
        ) : null}

        {/* Create Team Member Account Form */}
        <form
          onSubmit={handleCreateAccount}
          className="mt-5 rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-4"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink-primary)]">
            <UserPlus className="h-4 w-4 text-[var(--accent-brass)]" />
            <span>{t.createAccountTitle}</span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="acc-email" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.memberEmailLabel}
              </label>
              <input
                id="acc-email"
                type="email"
                required
                placeholder={`sales@${officialDomain}`}
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-xs"
              />
            </div>
            <div>
              <label htmlFor="acc-name" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.memberNameLabel}
              </label>
              <input
                id="acc-name"
                type="text"
                required
                placeholder={locale === 'ar' ? 'أحمد حسن' : 'Ahmed Hassan'}
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="acc-pkg" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.selectRolePackageLabel}
              </label>
              <select
                id="acc-pkg"
                value={memberPkgId}
                onChange={(e) => setMemberPkgId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-xs"
              >
                {rolePackages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {locale === 'ar' ? p.nameAr : p.nameEn}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[var(--ink-secondary)]">{t.assignPropertiesLabel}:</span>
              {selectedCreatePkg?.isSuperAdmin ? (
                <StatusBadge tone="brass">{t.allPropertiesLabel}</StatusBadge>
              ) : (
                properties.map((p) => {
                  const checked = memberPropIds.includes(p.id);
                  return (
                    <label
                      key={p.id}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-ledger)] bg-white px-2.5 py-1"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setMemberPropIds((prev) =>
                            e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id)
                          )
                        }
                        className="h-3.5 w-3.5 accent-[var(--accent-brass)]"
                      />
                      <span>{p.code}</span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--ink-secondary)]">
                <input
                  type="checkbox"
                  checked={sendInviteMail}
                  onChange={(e) => setSendInviteMail(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--accent-brass)]"
                />
                {t.sendInviteEmailLabel}
              </label>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ink-primary)] px-4 py-2 text-xs font-semibold text-white"
              >
                <UserPlus className="h-3.5 w-3.5 text-[#e5c27b]" />
                {t.createAccountBtn}
              </button>
            </div>
          </div>
        </form>

        {/* Organization Role Accounts Directory */}
        <div className="mt-5">
          <h3 className="text-sm font-bold text-[var(--ink-primary)]">{t.memberDirectoryTitle}</h3>
          <div className="mt-2 space-y-2">
            {memberships.map((m) => {
              const isProtectedOwner = m.uid === ownerUid || m.uid === currentUid;
              const statusTone =
                m.status === 'SUSPENDED' ? 'crimson' : m.status === 'INVITED' ? 'amber' : 'emerald';
              return (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[var(--ink-primary)]">{m.displayName}</span>
                      <StatusBadge tone={statusTone}>{m.status || 'ACTIVE'}</StatusBadge>
                      {m.autoSyncedDomain ? (
                        <StatusBadge tone="brass">{t.officialSyncBadge}</StatusBadge>
                      ) : null}
                      {m.mfaEnrolled ? <StatusBadge tone="emerald">TOTP MFA</StatusBadge> : null}
                    </div>
                    <div className="mt-1 font-mono-num text-[11px] text-[var(--ink-muted)]">
                      {m.email || m.uid} •{' '}
                      {m.role === 'REGIONAL_GM' || m.propertyIds.length === 0
                        ? t.allPropertiesLabel
                        : m.propertyIds
                            .map((pid) => properties.find((p) => p.id === pid)?.code || pid)
                            .join(', ')}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Role package for ${m.displayName}`}
                      disabled={isProtectedOwner || busy}
                      value={
                        m.rolePackageId ||
                        rolePackages.find((p) => p.key === m.role)?.id ||
                        rolePackages[0]?.id ||
                        ''
                      }
                      onChange={(e) => onUpdateMemberAccount(m.id, { rolePackageId: e.target.value })}
                      className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-xs disabled:opacity-60"
                    >
                      {rolePackages.map((p) => (
                        <option key={p.id} value={p.id}>
                          {locale === 'ar' ? p.nameAr : p.nameEn}
                        </option>
                      ))}
                    </select>

                    {!isProtectedOwner ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            onUpdateMemberAccount(m.id, {
                              status: m.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED',
                            })
                          }
                          className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
                        >
                          {m.status === 'SUSPENDED' ? t.activateAccountBtn : t.suspendAccountBtn}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`${t.removeAccountBtn} ${m.displayName}`}
                          onClick={() => onDeleteMemberAccount(m.id)}
                          className="rounded-lg border border-red-200 bg-white p-1.5 text-[var(--accent-crimson)] hover:bg-[var(--accent-crimson-soft)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 2: Official Mail Authentication & Domain Auto-Sync */}
      <section className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-ledger)] pb-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]">
              <MailCheck className="h-5 w-5" />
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
                  <CheckCircle2 className="h-3 w-3" /> VERIFIED
                </span>
              ) : mailSyncConfig?.authStatus === 'AUTH_ERROR' ? (
                <span className="inline-flex items-center gap-1">
                  <ShieldAlert className="h-3 w-3" /> AUTH_ERROR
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
                onChange={(e) => setOfficialDomain(e.target.value)}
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
                  {showMailPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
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

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--ink-primary)] px-4 py-2 text-xs font-semibold text-white"
              >
                <KeyRound className="h-3.5 w-3.5 text-[#e5c27b]" />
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
                  <Send className="h-3.5 w-3.5 text-[var(--accent-brass)]" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 text-[var(--accent-brass)]" />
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
    </div>
  );
}
