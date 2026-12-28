'use client';

import { useCallback, useState } from 'react';
import { resolveDefaultMailSettings } from '@/shared/domainDefaults';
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
import { MemberAccountsCard } from './admin/MemberAccountsCard';
import { OfficialMailAuthCard } from './admin/OfficialMailAuthCard';
import { RolePackagesCard } from './admin/RolePackagesCard';

export interface RolePackagesMailAdminProps {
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
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [officialDomain, setOfficialDomain] = useState(
    () => mailSyncConfig?.officialDomain || resolveDefaultMailSettings().officialDomain
  );

  const handleDomainChange = useCallback((domain: string) => {
    setOfficialDomain(domain);
  }, []);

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

      <RolePackagesCard
        locale={locale}
        rolePackages={rolePackages}
        busy={busy}
        onBusyChange={setBusy}
        onFeedback={setBanner}
        onSaveRolePackage={onSaveRolePackage}
      />

      <MemberAccountsCard
        locale={locale}
        officialDomain={officialDomain}
        properties={properties}
        rolePackages={rolePackages}
        memberships={memberships}
        currentUid={currentUid}
        ownerUid={ownerUid}
        busy={busy}
        onBusyChange={setBusy}
        onFeedback={setBanner}
        onCreateMemberAccount={onCreateMemberAccount}
        onUpdateMemberAccount={onUpdateMemberAccount}
        onDeleteMemberAccount={onDeleteMemberAccount}
      />

      <OfficialMailAuthCard
        locale={locale}
        rolePackages={rolePackages}
        mailSyncConfig={mailSyncConfig}
        mailNotifications={mailNotifications}
        busy={busy}
        onBusyChange={setBusy}
        onFeedback={setBanner}
        onDomainChange={handleDomainChange}
        onAuthenticateMail={onAuthenticateMail}
        onSyncOfficialDomain={onSyncOfficialDomain}
      />
    </div>
  );
}
