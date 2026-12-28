import crypto from 'node:crypto';
import { DEFAULT_OFFICIAL_DOMAIN, PRIMARY_ADMIN_EMAIL } from '../../../shared/domainDefaults';
import {
  buildDefaultRolePackageDocs,
  DEFAULT_ROLE_PACKAGES,
  isOfficialEmailForDomain,
  sanitizePermissionsForBaseRole,
} from '../../../shared/rolePackages';
import type {
  MailNotificationLog,
  Membership,
  RoleCode,
  RolePackage,
  RolePermissions,
  Tenant,
} from '../../../shared/types';
import type { DbAdapter } from '../../core/dbTypes';
import { ApiError } from '../../core/httpUtils';
import { assertSuperAdminRgm } from '../../core/permissions';
import { appendAuditLog } from '../audit/audit.service';
import {
  dispatchGovernanceNotification,
  getOrInitMailSyncConfig,
  type MailTransportDeps,
} from '../mail/mail.service';

export const TENANT_MEMBER_SCOPED_COLLECTIONS = [
  'properties',
  'memberships',
  'role_packages',
  'fx_rates',
  'channels',
  'pipelines',
  'rate_plans',
  'conflict_cases',
  'channel_restriction_requests',
  'market_playbooks',
  'workflow_runs',
  'workflow_step_logs',
  'leads_accounts',
  'import_batches',
  'import_quarantine_rows',
  'audit_logs',
  'mail_sync_configs',
  'mail_notifications',
] as const;

export async function ensurePrimaryAdminMembership(db: DbAdapter, tenant: Tenant): Promise<void> {
  const existingForAdmin = await db
    .collection<Membership>('memberships')
    .where('email', '==', PRIMARY_ADMIN_EMAIL)
    .limit(5)
    .get();
  const inThisTenant = existingForAdmin.docs.map((d) => d.data()!).find((m) => m.tenantId === tenant.id);
  const now = new Date().toISOString();
  const rgmDefault = DEFAULT_ROLE_PACKAGES.REGIONAL_GM;

  if (inThisTenant) {
    if (inThisTenant.role !== 'REGIONAL_GM' || inThisTenant.status === 'SUSPENDED') {
      await db.collection<Membership>('memberships').doc(inThisTenant.id).update({
        role: 'REGIONAL_GM',
        rolePackageId: `${tenant.id}_pkg_regional_gm`,
        rolePackageNameEn: rgmDefault.nameEn,
        rolePackageNameAr: rgmDefault.nameAr,
        permissions: { ...rgmDefault.permissions },
        propertyIds: [],
        status: inThisTenant.uid.startsWith('pending_') ? 'INVITED' : 'ACTIVE',
        autoSyncedDomain: true,
        updatedAt: now,
      });
    }
    return;
  }

  // Only auto-seed primary admin once globally across the deployment so separate test/isolated tenants are unaffected
  if (!existingForAdmin.empty) {
    return;
  }

  const inviteHash = crypto.createHash('sha256').update(PRIMARY_ADMIN_EMAIL).digest('hex').slice(0, 12);
  const memberId = `${tenant.id}_invite_${inviteHash}`;
  const adminInvite: Membership = {
    id: memberId,
    tenantId: tenant.id,
    uid: `pending_${inviteHash}`,
    email: PRIMARY_ADMIN_EMAIL,
    displayName: 'Khatab (RGM Super Admin)',
    role: 'REGIONAL_GM',
    rolePackageId: `${tenant.id}_pkg_regional_gm`,
    rolePackageNameEn: rgmDefault.nameEn,
    rolePackageNameAr: rgmDefault.nameAr,
    permissions: { ...rgmDefault.permissions },
    propertyIds: [],
    status: 'INVITED',
    invitedByUid: tenant.ownerUid,
    autoSyncedDomain: isOfficialEmailForDomain(PRIMARY_ADMIN_EMAIL, tenant.officialDomain || DEFAULT_OFFICIAL_DOMAIN),
    mfaEnrolled: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
    updatedAt: now,
  };
  await db.collection<Membership>('memberships').doc(memberId).set(adminInvite);
}

export async function ensureTenantRolePackages(db: DbAdapter, tenant: Tenant): Promise<RolePackage[]> {
  const snap = await db.collection<RolePackage>('role_packages').where('tenantId', '==', tenant.id).limit(50).get();
  const existing = snap.docs.map((d) => d.data()!);
  const existingKeys = new Set(existing.map((p) => p.key));
  const defaults = buildDefaultRolePackageDocs(
    tenant.id,
    tenant.ownerUid,
    tenant.memberUids,
    new Date().toISOString()
  );
  for (const defPkg of defaults) {
    if (!existingKeys.has(defPkg.key)) {
      await db.collection<RolePackage>('role_packages').doc(defPkg.id).set(defPkg);
      existing.push(defPkg);
    }
  }
  return existing.sort((a, b) => Number(b.isSuperAdmin) - Number(a.isSuperAdmin) || a.nameEn.localeCompare(b.nameEn));
}

export async function syncTenantMemberUids(
  db: DbAdapter,
  tenantId: string,
  nextMemberUids?: string[]
): Promise<string[]> {
  const tenantDoc = await db.collection<Tenant>('tenants').doc(tenantId).get();
  if (!tenantDoc.exists || !tenantDoc.data()) {
    throw new ApiError(404, 'TENANT_NOT_FOUND');
  }
  const tenant = tenantDoc.data()!;
  let resolvedUids = nextMemberUids;
  if (!resolvedUids) {
    const memSnap = await db.collection<Membership>('memberships').where('tenantId', '==', tenantId).limit(100).get();
    const activeUids = memSnap.docs
      .map((d) => d.data()!)
      .filter((m) => m.status !== 'SUSPENDED' && m.uid && !m.uid.startsWith('pending_'))
      .map((m) => m.uid);
    resolvedUids = Array.from(new Set([tenant.ownerUid, ...activeUids]));
  } else {
    resolvedUids = Array.from(new Set([tenant.ownerUid, ...resolvedUids.filter(Boolean)]));
  }

  await db.collection<Tenant>('tenants').doc(tenantId).update({ memberUids: resolvedUids });

  await Promise.all(
    TENANT_MEMBER_SCOPED_COLLECTIONS.map(async (colName) => {
      const colSnap = await db
        .collection<{ id: string; memberUids?: string[] }>(colName)
        .where('tenantId', '==', tenantId)
        .limit(300)
        .get();
      await Promise.all(
        colSnap.docs.map((d) =>
          db.collection<{ memberUids: string[] }>(colName).doc(d.id).update({ memberUids: resolvedUids! })
        )
      );
    })
  );

  return resolvedUids;
}

export async function createOrUpdateRolePackage(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  actorUid: string,
  input: {
    key: string;
    baseRole: Exclude<RoleCode, 'REGIONAL_GM'>;
    nameEn: string;
    nameAr: string;
    descriptionEn: string;
    descriptionAr: string;
    permissions: Partial<RolePermissions>;
  }
): Promise<{ rolePackage: RolePackage }> {
  assertSuperAdminRgm(membership);
  const slug = input.key
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]+/g, '_')
    .slice(0, 48);
  if (!slug || slug === 'REGIONAL_GM') {
    throw new ApiError(400, 'INVALID_PACKAGE_KEY', 'Provide a non-reserved custom role package key.');
  }
  const now = new Date().toISOString();
  const pkgId = `${tenant.id}_pkg_${slug.toLowerCase()}`;
  const existingDoc = await db.collection<RolePackage>('role_packages').doc(pkgId).get();
  if (existingDoc.exists && existingDoc.data()?.isSuperAdmin) {
    throw new ApiError(403, 'SUPER_ADMIN_PACKAGE_LOCKED', 'REGIONAL_GM Super Admin package cannot be altered.');
  }

  const pkg: RolePackage = {
    id: pkgId,
    tenantId: tenant.id,
    key: slug,
    baseRole: input.baseRole,
    nameEn: input.nameEn.trim(),
    nameAr: input.nameAr.trim(),
    descriptionEn: input.descriptionEn.trim(),
    descriptionAr: input.descriptionAr.trim(),
    isSystemDefault: existingDoc.data()?.isSystemDefault ?? false,
    isSuperAdmin: false,
    permissions: sanitizePermissionsForBaseRole(input.baseRole, input.permissions),
    updatedAt: now,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  };
  await db.collection<RolePackage>('role_packages').doc(pkgId).set(pkg);

  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid,
    actorRole: 'REGIONAL_GM',
    actionType: 'ROLE_PACKAGE_SAVED',
    entityType: 'role_package',
    entityId: pkgId,
    summaryEn: `RGM Super Admin saved role package ${pkg.nameEn} (${pkg.key} -> ${pkg.baseRole}).`,
    summaryAr: `حفظ المدير الإقليمي حزمة الأدوار ${pkg.nameAr} (${pkg.key}).`,
    mfaVerified: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
    afterSnapshot: { key: pkg.key, baseRole: pkg.baseRole, permissions: pkg.permissions },
  });

  return { rolePackage: pkg };
}

export async function createMemberAccount(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  actorUid: string,
  input: {
    email: string;
    displayName: string;
    rolePackageId: string;
    propertyIds: string[];
    sendNotification?: boolean;
  },
  mailTransport?: MailTransportDeps
): Promise<{ member: Membership; notificationLog?: MailNotificationLog }> {
  assertSuperAdminRgm(membership);
  const normalizedEmail = input.email.trim().toLowerCase();

  const existingByEmail = await db
    .collection<Membership>('memberships')
    .where('email', '==', normalizedEmail)
    .limit(10)
    .get();
  if (existingByEmail.docs.some((d) => d.data()?.tenantId === tenant.id)) {
    throw new ApiError(409, 'MEMBER_ALREADY_EXISTS', `Account ${normalizedEmail} already exists in this tenant.`);
  }

  const packages = await ensureTenantRolePackages(db, tenant);
  const chosenPkg = packages.find((p) => p.id === input.rolePackageId || p.key === input.rolePackageId);
  if (!chosenPkg) {
    throw new ApiError(404, 'ROLE_PACKAGE_NOT_FOUND');
  }

  const mailCfg = await getOrInitMailSyncConfig(db, tenant);
  const now = new Date().toISOString();
  const inviteHash = crypto.createHash('sha256').update(normalizedEmail).digest('hex').slice(0, 12);
  const memberId = `${tenant.id}_invite_${inviteHash}`;

  const cleanPropertyIds = chosenPkg.isSuperAdmin
    ? []
    : Array.from(new Set(input.propertyIds.filter(Boolean)));

  const newMember: Membership = {
    id: memberId,
    tenantId: tenant.id,
    uid: `pending_${inviteHash}`,
    email: normalizedEmail,
    displayName: input.displayName.trim(),
    role: chosenPkg.baseRole,
    rolePackageId: chosenPkg.id,
    rolePackageNameEn: chosenPkg.nameEn,
    rolePackageNameAr: chosenPkg.nameAr,
    permissions: { ...chosenPkg.permissions },
    propertyIds: cleanPropertyIds,
    status: 'INVITED',
    invitedByUid: actorUid,
    autoSyncedDomain: isOfficialEmailForDomain(normalizedEmail, mailCfg.officialDomain),
    mfaEnrolled: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
    updatedAt: now,
  };
  await db.collection<Membership>('memberships').doc(memberId).set(newMember);

  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid,
    actorRole: 'REGIONAL_GM',
    actionType: 'ROLE_ACCOUNT_CREATED',
    entityType: 'membership',
    entityId: memberId,
    summaryEn: `RGM Super Admin created account ${normalizedEmail} with package ${chosenPkg.nameEn} (${cleanPropertyIds.length === 0 ? 'All Properties' : `${cleanPropertyIds.length} properties`}).`,
    summaryAr: `أنشأ المدير الإقليمي حساب ${normalizedEmail} بحزمة ${chosenPkg.nameAr}.`,
    mfaVerified: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
    afterSnapshot: { email: normalizedEmail, role: newMember.role, rolePackageId: chosenPkg.id },
  });

  let notificationLog: MailNotificationLog | undefined;
  if (input.sendNotification !== false && mailCfg.notifyOnAccountCreated) {
    notificationLog = await dispatchGovernanceNotification(
      db,
      tenant,
      {
        eventType: 'ROLE_ACCOUNT_CREATED',
        recipientEmails: [normalizedEmail],
        subject: `[${tenant.nameEn}] Your RGM Command Deck Role Account (${chosenPkg.nameEn})`,
        textBody: [
          `Hello ${newMember.displayName},`,
          `The Regional GM Super Admin provisioned your role account on ${tenant.nameEn}.`,
          `Role Package: ${chosenPkg.nameEn} (${newMember.role})`,
          `Official Domain Sync: ${newMember.autoSyncedDomain ? 'Verified Official Domain' : 'Invited External Account'}`,
          `Sign in with Google using ${normalizedEmail} to auto-activate your permissions.`,
        ].join('\n'),
        htmlBody: `<p>Hello <strong>${newMember.displayName}</strong>,</p><p>The Regional GM Super Admin provisioned your workspace account on <strong>${tenant.nameEn}</strong>.</p><ul><li><strong>Role Package:</strong> ${chosenPkg.nameEn}</li><li><strong>Official Domain Sync:</strong> ${newMember.autoSyncedDomain ? `@${mailCfg.officialDomain}` : 'Invited Account'}</li></ul><p>Sign in with Google using <code>${normalizedEmail}</code> to automatically activate and sync your workspace.</p>`,
        triggeredByUid: actorUid,
      },
      mailTransport
    );
  }

  return { member: newMember, notificationLog };
}

export async function updateMemberAccount(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  actorUid: string,
  memberId: string,
  input: {
    rolePackageId?: string;
    propertyIds?: string[];
    status?: 'ACTIVE' | 'SUSPENDED';
    displayName?: string;
  },
  mailTransport?: MailTransportDeps
): Promise<{ member: Membership; notificationLog?: MailNotificationLog }> {
  assertSuperAdminRgm(membership);
  const targetDoc = await db.collection<Membership>('memberships').doc(memberId).get();
  if (!targetDoc.exists || targetDoc.data()?.tenantId !== tenant.id) {
    throw new ApiError(404, 'MEMBER_NOT_FOUND');
  }
  const target = targetDoc.data()!;
  if (target.uid === tenant.ownerUid) {
    throw new ApiError(403, 'OWNER_SUPERADMIN_PROTECTED', 'Tenant Super Admin owner account cannot be downgraded or suspended here.');
  }

  const packages = await ensureTenantRolePackages(db, tenant);
  const pkg = input.rolePackageId
    ? packages.find((p) => p.id === input.rolePackageId || p.key === input.rolePackageId)
    : undefined;
  if (input.rolePackageId && !pkg) {
    throw new ApiError(404, 'ROLE_PACKAGE_NOT_FOUND');
  }

  const nextStatus =
    input.status ?? (target.status === 'INVITED' ? 'INVITED' : target.status || 'ACTIVE');
  const nextRole = pkg ? pkg.baseRole : target.role;
  const nextMember: Membership = {
    ...target,
    displayName: input.displayName?.trim() || target.displayName,
    role: nextRole,
    rolePackageId: pkg ? pkg.id : target.rolePackageId,
    rolePackageNameEn: pkg ? pkg.nameEn : target.rolePackageNameEn,
    rolePackageNameAr: pkg ? pkg.nameAr : target.rolePackageNameAr,
    permissions: pkg ? { ...pkg.permissions } : target.permissions,
    propertyIds:
      nextRole === 'REGIONAL_GM'
        ? []
        : input.propertyIds !== undefined
          ? Array.from(new Set(input.propertyIds.filter(Boolean)))
          : target.propertyIds,
    status: target.uid.startsWith('pending_') && nextStatus === 'ACTIVE' ? 'INVITED' : nextStatus,
    updatedAt: new Date().toISOString(),
  };

  await db.collection<Membership>('memberships').doc(memberId).set(nextMember);
  await syncTenantMemberUids(db, tenant.id);

  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid,
    actorRole: 'REGIONAL_GM',
    actionType: 'ROLE_ACCOUNT_UPDATED',
    entityType: 'membership',
    entityId: memberId,
    summaryEn: `RGM Super Admin updated ${target.email || target.displayName} -> ${nextMember.rolePackageNameEn || nextMember.role} (${nextMember.status}).`,
    summaryAr: `حدّث المدير الإقليمي حساب ${target.email || target.displayName} إلى ${nextMember.rolePackageNameAr || nextMember.role}.`,
    mfaVerified: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  });

  let notificationLog: MailNotificationLog | undefined;
  const mailCfg = await getOrInitMailSyncConfig(db, tenant);
  if (target.email && mailCfg.notifyOnAccountCreated) {
    notificationLog = await dispatchGovernanceNotification(
      db,
      tenant,
      {
        eventType: 'ROLE_ACCOUNT_UPDATED',
        recipientEmails: [target.email],
        subject: `[${tenant.nameEn}] Workspace Role Updated (${nextMember.rolePackageNameEn || nextMember.role})`,
        textBody: `Your account role on ${tenant.nameEn} was updated by the Regional GM Super Admin to ${nextMember.rolePackageNameEn || nextMember.role} (status: ${nextMember.status}).`,
        htmlBody: `<p>Your role on <strong>${tenant.nameEn}</strong> was updated to <strong>${nextMember.rolePackageNameEn || nextMember.role}</strong> (status: <code>${nextMember.status}</code>).</p>`,
        triggeredByUid: actorUid,
      },
      mailTransport
    );
  }

  return { member: nextMember, notificationLog };
}

export async function deleteMemberAccount(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  actorUid: string,
  memberId: string
) {
  assertSuperAdminRgm(membership);
  const targetDoc = await db.collection<Membership>('memberships').doc(memberId).get();
  if (!targetDoc.exists || targetDoc.data()?.tenantId !== tenant.id) {
    throw new ApiError(404, 'MEMBER_NOT_FOUND');
  }
  const target = targetDoc.data()!;
  if (target.uid === tenant.ownerUid || target.uid === actorUid) {
    throw new ApiError(403, 'OWNER_SUPERADMIN_PROTECTED', 'Cannot delete tenant owner or current Super Admin session.');
  }
  await db.collection<Membership>('memberships').doc(memberId).delete();
  await syncTenantMemberUids(db, tenant.id);

  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid,
    actorRole: 'REGIONAL_GM',
    actionType: 'ROLE_ACCOUNT_REMOVED',
    entityType: 'membership',
    entityId: memberId,
    summaryEn: `RGM Super Admin revoked role account ${target.email || target.displayName}.`,
    summaryAr: `أزال المدير الإقليمي حساب ${target.email || target.displayName}.`,
    mfaVerified: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  });

  return { removedId: memberId };
}
