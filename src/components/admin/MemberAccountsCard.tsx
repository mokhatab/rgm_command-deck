'use client';

import { Trash2, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getMessages } from '@/shared/i18n';
import type { LocaleCode, Membership, Property, RolePackage } from '@/shared/types';
import { StatusBadge } from '../ui/StatusBadge';

export interface MemberAccountsCardProps {
  locale: LocaleCode;
  officialDomain: string;
  properties: Property[];
  rolePackages: RolePackage[];
  memberships: Membership[];
  currentUid: string;
  ownerUid: string;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onFeedback: (banner: { kind: 'ok' | 'err'; text: string } | null) => void;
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
}

export function MemberAccountsCard({
  locale,
  officialDomain,
  properties,
  rolePackages,
  memberships,
  currentUid,
  ownerUid,
  busy,
  onBusyChange,
  onFeedback,
  onCreateMemberAccount,
  onUpdateMemberAccount,
  onDeleteMemberAccount,
}: MemberAccountsCardProps) {
  const t = getMessages(locale);

  const [memberEmail, setMemberEmail] = useState('');
  const [memberName, setMemberName] = useState('');
  const [memberPkgId, setMemberPkgId] = useState(
    rolePackages.find((p) => p.key === 'HOTEL_GM')?.id || rolePackages[0]?.id || ''
  );
  const [memberPropIds, setMemberPropIds] = useState<string[]>([]);
  const [sendInviteMail, setSendInviteMail] = useState(true);

  useEffect(() => {
    const fallbackPkg = rolePackages.find((p) => p.key === 'HOTEL_GM') || rolePackages[0];
    if (fallbackPkg && !rolePackages.some((p) => p.id === memberPkgId)) {
      setMemberPkgId(fallbackPkg.id);
    }
  }, [rolePackages, memberPkgId]);

  const selectedCreatePkg = rolePackages.find((p) => p.id === memberPkgId);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    onBusyChange(true);
    onFeedback(null);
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
      onFeedback({
        kind: 'ok',
        text:
          locale === 'ar'
            ? 'تم إنشاء الحساب وربطه بحزمة الأدوار وإرسال الإشعار.'
            : 'Created team role account and queued official notification.',
      });
    } catch (err) {
      onFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      onBusyChange(false);
    }
  };

  return (
    <section className="promax-card rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
      {/* Create Team Member Account Form */}
      <form
        onSubmit={handleCreateAccount}
        className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-4"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink-primary)]">
          <UserPlus className="h-4 w-4 text-[var(--accent-brass)]" aria-hidden="true" />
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
              className="login-interactive-btn inline-flex items-center gap-1.5 rounded-lg bg-[var(--ink-primary)] px-4 py-2 text-xs font-semibold text-white"
            >
              <UserPlus className="h-3.5 w-3.5 text-[#e5c27b]" aria-hidden="true" />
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
                className="promax-card flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs"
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
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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
  );
}
