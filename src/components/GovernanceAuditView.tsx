'use client';

import { Globe2, PlusCircle, Shield, Users } from 'lucide-react';
import { useState } from 'react';
import { getMessages } from '@/shared/i18n';
import type {
  AuditLog,
  CurrencyCode,
  FxRate,
  LocaleCode,
  MailNotificationLog,
  MailSyncConfigPublic,
  Membership,
  Property,
  RoleCode,
  RolePackage,
  RolePermissions,
} from '@/shared/types';
import { RolePackagesMailAdmin } from './RolePackagesMailAdmin';
import { StatusBadge } from './ui/StatusBadge';

interface GovernanceAuditViewProps {
  locale: LocaleCode;
  activeRole: RoleCode;
  currentUid: string;
  ownerUid: string;
  isTenantOwner: boolean;
  effectivePermissions: RolePermissions;
  properties: Property[];
  rolePackages: RolePackage[];
  memberships: Membership[];
  mailSyncConfig?: MailSyncConfigPublic;
  mailNotifications: MailNotificationLog[];
  fxRates: FxRate[];
  auditLogs: AuditLog[];
  onSwitchSandboxRole: (role: RoleCode) => Promise<void>;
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
  onUpdateFxRate: (payload: {
    baseCurrency: CurrencyCode;
    quoteCurrency: CurrencyCode;
    rateMicros: number;
    effectiveDate: string;
  }) => Promise<void>;
  onCreateProperty: (payload: {
    code: string;
    nameEn: string;
    nameAr: string;
    cityEn: string;
    cityAr: string;
    totalRooms: number;
    occupiedRooms: number;
    baseCurrency: CurrencyCode;
    variableCostPerRoomMajor: string;
    barDefaultMajor: string;
  }) => Promise<void>;
}

export function GovernanceAuditView({
  locale,
  activeRole,
  currentUid,
  ownerUid,
  isTenantOwner,
  effectivePermissions,
  properties,
  rolePackages,
  memberships,
  mailSyncConfig,
  mailNotifications,
  fxRates,
  auditLogs,
  onSwitchSandboxRole,
  onSaveRolePackage,
  onCreateMemberAccount,
  onUpdateMemberAccount,
  onDeleteMemberAccount,
  onAuthenticateMail,
  onSyncOfficialDomain,
  onUpdateFxRate,
  onCreateProperty,
}: GovernanceAuditViewProps) {
  const t = getMessages(locale);
  const [baseCur, setBaseCur] = useState<CurrencyCode>('USD');
  const [quoteCur, setQuoteCur] = useState<CurrencyCode>('EGP');
  const [rateMicros, setRateMicros] = useState(49_500_000);
  const [effectiveDate] = useState(new Date().toISOString().slice(0, 10));

  const [propCode, setPropCode] = useState('SSH-BAY');
  const [propNameEn, setPropNameEn] = useState('Sharm El-Sheikh Bay Resort');
  const [propNameAr, setPropNameAr] = useState('منتجع خليج شرم الشيخ');
  const [propCityEn, setPropCityEn] = useState('Sharm El-Sheikh');
  const [propCityAr, setPropCityAr] = useState('شرم الشيخ');
  const [propRooms, setPropRooms] = useState(210);
  const [propOcc, setPropOcc] = useState(145);
  const [propCur, setPropCur] = useState<CurrencyCode>('USD');
  const [propVarMajor] = useState('38.00');
  const [propBarMajor, setPropBarMajor] = useState('195.00');

  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleFxSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await onUpdateFxRate({ baseCurrency: baseCur, quoteCurrency: quoteCur, rateMicros, effectiveDate });
      setMsg(locale === 'ar' ? 'تم تحديث لقطة سعر الصرف.' : 'Updated FX snapshot rateMicros.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAddProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await onCreateProperty({
        code: propCode,
        nameEn: propNameEn,
        nameAr: propNameAr,
        cityEn: propCityEn,
        cityAr: propCityAr,
        totalRooms: propRooms,
        occupiedRooms: propOcc,
        baseCurrency: propCur,
        variableCostPerRoomMajor: propVarMajor,
        barDefaultMajor: propBarMajor,
      });
      setMsg(locale === 'ar' ? 'تمت إضافة الفندق للمجموعة.' : 'Added property to hotel group.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {msg ? (
        <div role="status" className="rounded-lg border border-emerald-200 bg-[var(--accent-emerald-soft)] px-4 py-2.5 text-sm text-[var(--accent-emerald)]">
          {msg}
        </div>
      ) : null}

      {effectivePermissions.canManageRolePackages || effectivePermissions.canManageMailAuth ? (
        <RolePackagesMailAdmin
          locale={locale}
          properties={properties}
          rolePackages={rolePackages}
          memberships={memberships}
          mailSyncConfig={mailSyncConfig}
          mailNotifications={mailNotifications}
          currentUid={currentUid}
          ownerUid={ownerUid}
          onSaveRolePackage={onSaveRolePackage}
          onCreateMemberAccount={onCreateMemberAccount}
          onUpdateMemberAccount={onUpdateMemberAccount}
          onDeleteMemberAccount={onDeleteMemberAccount}
          onAuthenticateMail={onAuthenticateMail}
          onSyncOfficialDomain={onSyncOfficialDomain}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2.5 border-b border-[var(--border-ledger)] pb-3">
            <Users className="h-5 w-5 text-[var(--accent-brass)]" />
            <h1 className="text-lg font-bold text-[var(--ink-primary)]">{t.teamAccessTitle}</h1>
          </div>
          <p className="mt-3 text-xs text-[var(--ink-muted)]">{t.teamAccessHint}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {(['REGIONAL_GM', 'HOTEL_GM', 'SALES_MANAGER', 'MARKETING_USER'] as RoleCode[]).map((role) => (
              <button
                key={role}
                type="button"
                disabled={!isTenantOwner || busy}
                onClick={() => onSwitchSandboxRole(role)}
                className={`rounded-lg border px-3 py-2 font-mono-num text-xs font-semibold transition ${
                  activeRole === role
                    ? 'border-[var(--accent-brass)] bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]'
                    : 'border-[var(--border-strong)] bg-white text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                {role}
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2.5 border-b border-[var(--border-ledger)] pb-3">
            <Globe2 className="h-5 w-5 text-[var(--accent-brass)]" />
            <h2 className="text-lg font-bold text-[var(--ink-primary)]">{t.fxRatesTitle}</h2>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {fxRates.map((fx) => (
              <div key={fx.id} className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-2.5 text-xs">
                <div className="font-mono-num font-bold">
                  {fx.baseCurrency}/{fx.quoteCurrency}
                </div>
                <div className="font-mono-num text-sm text-[var(--ink-primary)]">
                  {(fx.rateMicros / 1_000_000).toFixed(4)}
                </div>
                <div className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                  {fx.rateMicros} micros • {fx.effectiveDate}
                </div>
              </div>
            ))}
          </div>
          {effectivePermissions.canManageFxRates ? (
            <form onSubmit={handleFxSubmit} className="mt-4 grid gap-2.5 sm:grid-cols-4">
              <select
                aria-label="Base currency"
                value={baseCur}
                onChange={(e) => setBaseCur(e.target.value as CurrencyCode)}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 font-mono-num text-xs"
              >
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="EGP">EGP</option>
              </select>
              <select
                aria-label="Quote currency"
                value={quoteCur}
                onChange={(e) => setQuoteCur(e.target.value as CurrencyCode)}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 font-mono-num text-xs"
              >
                <option value="EGP">EGP</option>
                <option value="EUR">EUR</option>
                <option value="USD">USD</option>
              </select>
              <input
                aria-label="Rate micros"
                type="number"
                value={rateMicros}
                onChange={(e) => setRateMicros(Number(e.target.value))}
                className="rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-2 font-mono-num text-xs"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[var(--ink-primary)] px-3 py-2 text-xs font-semibold text-white"
              >
                {t.saveFxBtn}
              </button>
            </form>
          ) : (
            <p className="mt-3 text-xs text-[var(--ink-muted)]">{t.readOnlyRoleNotice}</p>
          )}
        </section>
      </div>

      {effectivePermissions.canManageProperties ? (
        <section className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2 border-b border-[var(--border-ledger)] pb-3">
            <PlusCircle className="h-5 w-5 text-[var(--accent-brass)]" />
            <h2 className="text-base font-bold text-[var(--ink-primary)]">{t.addPropertyTitle}</h2>
          </div>
          <form onSubmit={handleAddProperty} className="mt-4 grid gap-3 sm:grid-cols-5">
            <input aria-label="Code" value={propCode} onChange={(e) => setPropCode(e.target.value)} placeholder="Code" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 font-mono-num text-xs" />
            <input aria-label="English Name" value={propNameEn} onChange={(e) => setPropNameEn(e.target.value)} placeholder="English Name" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-xs" />
            <input aria-label="Arabic Name" value={propNameAr} onChange={(e) => setPropNameAr(e.target.value)} placeholder="Arabic Name" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-xs" />
            <input aria-label="City EN" value={propCityEn} onChange={(e) => setPropCityEn(e.target.value)} placeholder="City EN" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-xs" />
            <input aria-label="City AR" value={propCityAr} onChange={(e) => setPropCityAr(e.target.value)} placeholder="City AR" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 text-xs" />
            <input aria-label="Rooms" type="number" value={propRooms} onChange={(e) => setPropRooms(Number(e.target.value))} placeholder="Rooms" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 font-mono-num text-xs" />
            <input aria-label="Occupied" type="number" value={propOcc} onChange={(e) => setPropOcc(Number(e.target.value))} placeholder="Occupied" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 font-mono-num text-xs" />
            <select aria-label="Currency" value={propCur} onChange={(e) => setPropCur(e.target.value as CurrencyCode)} className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-xs">
              <option value="EGP">EGP</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </select>
            <input aria-label="BAR Default" value={propBarMajor} onChange={(e) => setPropBarMajor(e.target.value)} placeholder="BAR Default" className="rounded-lg border border-[var(--border-strong)] px-3 py-2 font-mono-num text-xs" />
            <button type="submit" disabled={busy} className="rounded-lg bg-[var(--ink-primary)] px-3 py-2 text-xs font-semibold text-white">
              {t.createPropertyBtn}
            </button>
          </form>
        </section>
      ) : null}

      {effectivePermissions.canViewAuditLog ? (
        <section className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2 border-b border-[var(--border-ledger)] pb-3">
            <Shield className="h-5 w-5 text-[var(--accent-brass)]" />
            <h2 className="text-lg font-bold text-[var(--ink-primary)]">{t.auditTitle}</h2>
          </div>
          <div className="mt-4 space-y-2">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num font-bold text-[var(--ink-primary)]">{log.actionType}</span>
                    <span className="rounded border border-[var(--border-ledger)] bg-white px-1.5 py-0.5 font-mono-num text-[11px]">
                      {log.actorRole}
                    </span>
                    {log.mfaVerified ? <StatusBadge tone="emerald">MFA Verified</StatusBadge> : null}
                  </div>
                  <p className="mt-1 text-[var(--ink-secondary)]">
                    {locale === 'ar' ? log.summaryAr : log.summaryEn}
                  </p>
                </div>
                <time className="font-mono-num text-[11px] text-[var(--ink-muted)]">
                  {log.createdAt.replace('T', ' ').slice(0, 19)}
                </time>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
