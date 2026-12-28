import crypto from 'node:crypto';
import {
  DEFAULT_OFFICIAL_DOMAIN,
  LEGACY_DEFAULT_DOMAINS,
  PRIMARY_ADMIN_EMAIL,
} from '../../../shared/domainDefaults';
import { parseMajorStringToMinor } from '../../../shared/money';
import {
  DEFAULT_ROLE_PACKAGES,
  isOfficialEmailForDomain,
  resolveEffectivePermissions,
  sanitizePermissionsForBaseRole,
} from '../../../shared/rolePackages';
import type {
  AuditLog,
  Channel,
  ChannelRestrictionRequest,
  ConflictCase,
  CurrencyCode,
  FxRate,
  ImportBatch,
  ImportQuarantineRow,
  LeadAccount,
  MailNotificationLog,
  MailSyncConfigPublic,
  MarketPlaybook,
  Membership,
  Pipeline,
  Property,
  RatePlan,
  RoleCode,
  RolePackage,
  Tenant,
  WorkflowRun,
  WorkflowStepLog,
} from '../../../shared/types';
import type { VerifiedIdentity } from '../../core/authMiddleware';
import type { DbAdapter } from '../../core/dbTypes';
import { ApiError } from '../../core/httpUtils';
import { assertPackagePermission, hasPropertyAccess } from '../../core/permissions';
import { appendAuditLog } from '../audit/audit.service';
import {
  dispatchGovernanceNotification,
  getOrInitMailSyncConfig,
  type MailTransportDeps,
} from '../mail/mail.service';
import {
  createMemberAccount,
  createOrUpdateRolePackage,
  deleteMemberAccount,
  ensurePrimaryAdminMembership,
  ensureTenantRolePackages,
  syncTenantMemberUids,
  updateMemberAccount,
} from './tenancy.admin';
import { buildTenantBootstrapFixtures } from './tenancy.seed';

export {
  createMemberAccount,
  createOrUpdateRolePackage,
  deleteMemberAccount,
  ensurePrimaryAdminMembership,
  ensureTenantRolePackages,
  syncTenantMemberUids,
  updateMemberAccount,
};

export interface WebhookSecretDoc {
  tenantId: string;
  secretHex: string;
  rotatedAt: string;
}

interface MfaEnrollmentDoc {
  uid: string;
  secretBase32: string;
  verified: boolean;
  lastVerifiedAt?: string;
}

export async function bootstrapTenantPortfolio(
  db: DbAdapter,
  identity: VerifiedIdentity,
  customNameEn?: string,
  customNameAr?: string
): Promise<{ tenant: Tenant; seeded: boolean }> {
  const existingMemberships = await db
    .collection<Membership>('memberships')
    .where('uid', '==', identity.uid)
    .limit(1)
    .get();

  const first = existingMemberships.docs[0]?.data();
  if (first) {
    const tenantDoc = await db.collection<Tenant>('tenants').doc(first.tenantId).get();
    if (tenantDoc.exists && tenantDoc.data()) {
      return { tenant: tenantDoc.data()!, seeded: false };
    }
  }

  const fixtures = buildTenantBootstrapFixtures(identity, customNameEn, customNameAr);
  const { tenant } = fixtures;

  await db.collection<Tenant>('tenants').doc(tenant.id).set(tenant);
  await db.collection<WebhookSecretDoc>('webhook_secrets').doc(tenant.id).set(fixtures.webhookSecret);

  await Promise.all([
    ...fixtures.properties.map((prop) => db.collection<Property>('properties').doc(prop.id).set(prop)),
    db.collection<Membership>('memberships').doc(fixtures.ownerMembership.id).set(fixtures.ownerMembership),
    ...fixtures.fxRates.map((fx) => db.collection<FxRate>('fx_rates').doc(fx.id).set(fx)),
    ...fixtures.channels.map((ch) => db.collection<Channel>('channels').doc(ch.id).set(ch)),
    ...fixtures.pipelines.map((pip) => db.collection<Pipeline>('pipelines').doc(pip.id).set(pip)),
    ...fixtures.ratePlans.map((rp) => db.collection<RatePlan>('rate_plans').doc(rp.id).set(rp)),
    db.collection<ConflictCase>('conflict_cases').doc(fixtures.conflict.id).set(fixtures.conflict),
    db
      .collection<ChannelRestrictionRequest>('channel_restriction_requests')
      .doc(fixtures.restrictionRequest.id)
      .set(fixtures.restrictionRequest),
    ...fixtures.playbooks.map((pb) => db.collection<MarketPlaybook>('market_playbooks').doc(pb.id).set(pb)),
    ...fixtures.leads.map((lead) => db.collection<LeadAccount>('leads_accounts').doc(lead.id).set(lead)),
    ...fixtures.defaultRolePackages.map((pkg) => db.collection<RolePackage>('role_packages').doc(pkg.id).set(pkg)),
    db.collection<MailSyncConfigPublic>('mail_sync_configs').doc(tenant.id).set(fixtures.defaultMailConfig),
  ]);

  await ensurePrimaryAdminMembership(db, tenant);

  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid: identity.uid,
    actorRole: 'REGIONAL_GM',
    actionType: 'TENANT_PORTFOLIO_BOOTSTRAPPED',
    entityType: 'tenant',
    entityId: tenant.id,
    summaryEn: `Initialized 3-property portfolio (${tenant.nameEn}) with 4 role packages, 5 market playbooks, and FX snapshots.`,
    summaryAr: `تمت تهيئة محفظة ٣ فنادق (${tenant.nameAr}) مع ٤ حزم أدوار و٥ خطط توسع ولقطات أسعار الصرف.`,
    mfaVerified: false,
    ownerUid: identity.uid,
    memberUids: tenant.memberUids,
    afterSnapshot: {
      propertyCount: fixtures.properties.length,
      rolePackageCount: fixtures.defaultRolePackages.length,
      playbookCount: fixtures.playbooks.length,
      conflictId: fixtures.conflict.id,
    },
  });

  return { tenant, seeded: true };
}

export async function resolveOrSyncMemberForIdentity(
  db: DbAdapter,
  identity: VerifiedIdentity,
  requestedTenantId?: string,
  mailTransport?: MailTransportDeps
): Promise<{ tenant: Tenant; membership: Membership } | null> {
  let membership: Membership | undefined;
  if (requestedTenantId) {
    const memDoc = await db
      .collection<Membership>('memberships')
      .doc(`${requestedTenantId}_${identity.uid}`)
      .get();
    if (memDoc.exists) {
      membership = memDoc.data();
    }
  } else {
    const snap = await db.collection<Membership>('memberships').where('uid', '==', identity.uid).limit(10).get();
    membership = snap.docs[0]?.data();
  }

  const normalizedEmail = identity.email?.trim().toLowerCase();
  const canVerifyEmail = Boolean(normalizedEmail && identity.emailVerified !== false);

  // 1) Check pending RGM-created account invite matching verified Google email
  if (!membership && canVerifyEmail && normalizedEmail) {
    const inviteSnap = await db
      .collection<Membership>('memberships')
      .where('email', '==', normalizedEmail)
      .limit(10)
      .get();
    const matchedInvite = inviteSnap.docs
      .map((d) => d.data()!)
      .find((m) => (!requestedTenantId || m.tenantId === requestedTenantId));

    if (matchedInvite) {
      if (matchedInvite.status === 'SUSPENDED') {
        const tenantDoc = await db.collection<Tenant>('tenants').doc(matchedInvite.tenantId).get();
        if (tenantDoc.exists && tenantDoc.data()) {
          return { tenant: tenantDoc.data()!, membership: matchedInvite };
        }
      }
      const tenantDoc = await db.collection<Tenant>('tenants').doc(matchedInvite.tenantId).get();
      if (tenantDoc.exists && tenantDoc.data()) {
        const tenant = tenantDoc.data()!;
        const now = new Date().toISOString();
        const activeId = `${tenant.id}_${identity.uid}`;
        const nextMemberUids = Array.from(new Set([...tenant.memberUids, identity.uid]));
        const claimed: Membership = {
          ...matchedInvite,
          id: activeId,
          uid: identity.uid,
          email: normalizedEmail,
          displayName: identity.name || matchedInvite.displayName,
          status: 'ACTIVE',
          autoSyncedDomain: isOfficialEmailForDomain(normalizedEmail, tenant.officialDomain),
          memberUids: nextMemberUids,
          updatedAt: now,
        };
        await db.collection<Membership>('memberships').doc(activeId).set(claimed);
        if (matchedInvite.id !== activeId) {
          await db.collection<Membership>('memberships').doc(matchedInvite.id).delete();
        }
        await syncTenantMemberUids(db, tenant.id, nextMemberUids);
        const refreshedTenant = (await db.collection<Tenant>('tenants').doc(tenant.id).get()).data()!;

        await appendAuditLog(db, {
          tenantId: tenant.id,
          actorUid: identity.uid,
          actorRole: claimed.role,
          actionType: 'MEMBER_ACCOUNT_ACTIVATED',
          entityType: 'membership',
          entityId: activeId,
          summaryEn: `Verified login activated invited role account ${normalizedEmail} (${claimed.rolePackageNameEn || claimed.role}).`,
          summaryAr: `تم تفعيل الحساب المضاف ${normalizedEmail} تلقائياً بحزمة ${claimed.rolePackageNameAr || claimed.role}.`,
          mfaVerified: false,
          ownerUid: tenant.ownerUid,
          memberUids: refreshedTenant.memberUids,
        });

        const mailCfg = await getOrInitMailSyncConfig(db, refreshedTenant);
        if (mailCfg.notifyOnAccountCreated) {
          await dispatchGovernanceNotification(
            db,
            refreshedTenant,
            {
              eventType: 'DOMAIN_AUTO_SYNC',
              recipientEmails: [normalizedEmail],
              subject: `[${refreshedTenant.nameEn}] Workspace Account Activated (${claimed.rolePackageNameEn || claimed.role})`,
              textBody: `Your RGM Command Deck role account (${claimed.rolePackageNameEn || claimed.role}) for ${refreshedTenant.nameEn} is now active and synced.`,
              htmlBody: `<p>Your <strong>RGM Command Deck</strong> role account for <strong>${refreshedTenant.nameEn}</strong> is now active and synced.</p><p>Role Package: <strong>${claimed.rolePackageNameEn || claimed.role}</strong></p>`,
              triggeredByUid: identity.uid,
            },
            mailTransport
          );
        }
        return { tenant: refreshedTenant, membership: claimed };
      }
    }
  }

  // 1b) Direct verified login for PRIMARY_ADMIN_EMAIL binds as Super Admin on existing primary tenant
  if (!membership && canVerifyEmail && normalizedEmail === PRIMARY_ADMIN_EMAIL) {
    const tenantSnap = await db.collection<Tenant>('tenants').limit(10).get();
    const allTenants = tenantSnap.docs.map((d) => d.data()!).filter(Boolean);
    const primaryTenant =
      (requestedTenantId ? allTenants.find((t) => t.id === requestedTenantId) : undefined) ||
      allTenants.find((t) => t.officialDomain === DEFAULT_OFFICIAL_DOMAIN) ||
      allTenants.find((t) => !t.officialDomain || LEGACY_DEFAULT_DOMAINS.has(t.officialDomain)) ||
      allTenants[0];

    if (primaryTenant) {
      await ensureTenantRolePackages(db, primaryTenant);
      const now = new Date().toISOString();
      const activeId = `${primaryTenant.id}_${identity.uid}`;
      const rgmDefault = DEFAULT_ROLE_PACKAGES.REGIONAL_GM;
      const nextMemberUids = Array.from(new Set([...primaryTenant.memberUids, identity.uid]));
      const adminMem: Membership = {
        id: activeId,
        tenantId: primaryTenant.id,
        uid: identity.uid,
        email: normalizedEmail,
        displayName: identity.name || 'Khatab (RGM Super Admin)',
        role: 'REGIONAL_GM',
        rolePackageId: `${primaryTenant.id}_pkg_regional_gm`,
        rolePackageNameEn: rgmDefault.nameEn,
        rolePackageNameAr: rgmDefault.nameAr,
        permissions: { ...rgmDefault.permissions },
        propertyIds: [],
        status: 'ACTIVE',
        invitedByUid: primaryTenant.ownerUid,
        autoSyncedDomain: true,
        mfaEnrolled: false,
        ownerUid: primaryTenant.ownerUid,
        memberUids: nextMemberUids,
        updatedAt: now,
      };
      await db.collection<Membership>('memberships').doc(activeId).set(adminMem);
      await syncTenantMemberUids(db, primaryTenant.id, nextMemberUids);
      const refreshedTenant = (await db.collection<Tenant>('tenants').doc(primaryTenant.id).get()).data()!;

      await appendAuditLog(db, {
        tenantId: primaryTenant.id,
        actorUid: identity.uid,
        actorRole: 'REGIONAL_GM',
        actionType: 'PRIMARY_ADMIN_SYNCED',
        entityType: 'membership',
        entityId: activeId,
        summaryEn: `Verified login synced primary Super Admin account ${normalizedEmail}.`,
        summaryAr: `تم تفعيل حساب المدير الإقليمي الأعلى الرئيسي ${normalizedEmail}.`,
        mfaVerified: false,
        ownerUid: primaryTenant.ownerUid,
        memberUids: refreshedTenant.memberUids,
      });

      return { tenant: refreshedTenant, membership: adminMem };
    }
  }

  // 2) Official Domain Auto-Join for unlisted official domain emails (when enabled by RGM Super Admin)
  if (!membership && canVerifyEmail && normalizedEmail) {
    const emailDomain = normalizedEmail.split('@')[1];
    const autoJoinSnap = await db
      .collection<MailSyncConfigPublic>('mail_sync_configs')
      .where('domainAutoJoinEnabled', '==', true)
      .limit(20)
      .get();
    const matchedCfg = autoJoinSnap.docs
      .map((d) => d.data()!)
      .find(
        (cfg) =>
          cfg.officialDomain.trim().toLowerCase() === emailDomain &&
          (!requestedTenantId || cfg.tenantId === requestedTenantId)
      );

    if (matchedCfg) {
      const tenantDoc = await db.collection<Tenant>('tenants').doc(matchedCfg.tenantId).get();
      if (tenantDoc.exists && tenantDoc.data()) {
        const tenant = tenantDoc.data()!;
        const packages = await ensureTenantRolePackages(db, tenant);
        const chosenPkg =
          packages.find((p) => p.id === matchedCfg.defaultAutoJoinPackageId && !p.isSuperAdmin) ||
          packages.find((p) => p.key === 'SALES_MANAGER') ||
          packages[0];

        if (chosenPkg) {
          const now = new Date().toISOString();
          const activeId = `${tenant.id}_${identity.uid}`;
          const nextMemberUids = Array.from(new Set([...tenant.memberUids, identity.uid]));
          const createdMem: Membership = {
            id: activeId,
            tenantId: tenant.id,
            uid: identity.uid,
            email: normalizedEmail,
            displayName: identity.name || normalizedEmail.split('@')[0] || normalizedEmail,
            role: chosenPkg.isSuperAdmin ? 'SALES_MANAGER' : chosenPkg.baseRole,
            rolePackageId: chosenPkg.id,
            rolePackageNameEn: chosenPkg.nameEn,
            rolePackageNameAr: chosenPkg.nameAr,
            permissions: sanitizePermissionsForBaseRole(
              chosenPkg.isSuperAdmin ? 'SALES_MANAGER' : chosenPkg.baseRole,
              chosenPkg.permissions
            ),
            propertyIds: [],
            status: 'ACTIVE',
            invitedByUid: tenant.ownerUid,
            autoSyncedDomain: true,
            mfaEnrolled: false,
            ownerUid: tenant.ownerUid,
            memberUids: nextMemberUids,
            updatedAt: now,
          };
          await db.collection<Membership>('memberships').doc(activeId).set(createdMem);
          await syncTenantMemberUids(db, tenant.id, nextMemberUids);
          const refreshedTenant = (await db.collection<Tenant>('tenants').doc(tenant.id).get()).data()!;

          await appendAuditLog(db, {
            tenantId: tenant.id,
            actorUid: identity.uid,
            actorRole: createdMem.role,
            actionType: 'OFFICIAL_DOMAIN_AUTO_JOINED',
            entityType: 'membership',
            entityId: activeId,
            summaryEn: `Auto-synced official @${emailDomain} account ${normalizedEmail} under ${chosenPkg.nameEn}.`,
            summaryAr: `تمت المزامنة التلقائية لحساب النطاق الرسمي @${emailDomain} (${normalizedEmail}) بحزمة ${chosenPkg.nameAr}.`,
            mfaVerified: false,
            ownerUid: tenant.ownerUid,
            memberUids: refreshedTenant.memberUids,
          });

          await dispatchGovernanceNotification(
            db,
            refreshedTenant,
            {
              eventType: 'DOMAIN_AUTO_SYNC',
              recipientEmails: [normalizedEmail, matchedCfg.senderEmail],
              subject: `[${refreshedTenant.nameEn}] Official Domain Auto-Sync Joined (${normalizedEmail})`,
              textBody: `${normalizedEmail} verified via Google on official domain @${emailDomain} and auto-synced to ${refreshedTenant.nameEn} (${chosenPkg.nameEn}).`,
              htmlBody: `<p><strong>${normalizedEmail}</strong> verified via official domain <code>@${emailDomain}</code> and auto-synced to <strong>${refreshedTenant.nameEn}</strong>.</p><p>Assigned Package: <strong>${chosenPkg.nameEn}</strong></p>`,
              triggeredByUid: identity.uid,
            },
            mailTransport
          );

          return { tenant: refreshedTenant, membership: createdMem };
        }
      }
    }
  }

  if (!membership) return null;

  const tenantDoc = await db.collection<Tenant>('tenants').doc(membership.tenantId).get();
  if (!tenantDoc.exists || !tenantDoc.data()) return null;
  return { tenant: tenantDoc.data()!, membership };
}

export async function getWorkspaceSnapshot(
  db: DbAdapter,
  identity: VerifiedIdentity,
  requestedTenantId?: string,
  mailTransport?: MailTransportDeps
) {
  const resolved = await resolveOrSyncMemberForIdentity(db, identity, requestedTenantId, mailTransport);
  if (!resolved) {
    return { initialized: false, tenants: [], mfaEnrolled: false };
  }

  let { tenant } = resolved;
  const activeMembership = resolved.membership;
  if (activeMembership.status === 'SUSPENDED') {
    throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'Your tenant role account has been suspended by the RGM Super Admin.');
  }

  const tenantId = tenant.id;
  const effectivePermissions = resolveEffectivePermissions(activeMembership);
  if (tenant.officialDomain === DEFAULT_OFFICIAL_DOMAIN || (!tenant.officialDomain || LEGACY_DEFAULT_DOMAINS.has(tenant.officialDomain))) {
    await ensurePrimaryAdminMembership(db, tenant);
  }

  const [
    rolePackages,
    mailSyncConfig,
    mfaDoc,
    propsSnap,
    fxSnap,
    channelsSnap,
    pipelinesSnap,
    plansSnap,
    conflictsSnap,
    reqsSnap,
    playbooksSnap,
    runsSnap,
    stepsSnap,
    leadsSnap,
    batchesSnap,
    quarantineSnap,
    auditsSnap,
    tenantMembersSnap,
    mailLogsSnap,
  ] = await Promise.all([
    ensureTenantRolePackages(db, tenant),
    getOrInitMailSyncConfig(db, tenant),
    db.collection<MfaEnrollmentDoc>('mfa_enrollments').doc(identity.uid).get(),
    db.collection<Property>('properties').where('tenantId', '==', tenantId).limit(50).get(),
    db.collection<FxRate>('fx_rates').where('tenantId', '==', tenantId).limit(50).get(),
    db.collection<Channel>('channels').where('tenantId', '==', tenantId).limit(100).get(),
    db.collection<Pipeline>('pipelines').where('tenantId', '==', tenantId).limit(100).get(),
    db.collection<RatePlan>('rate_plans').where('tenantId', '==', tenantId).limit(200).get(),
    db.collection<ConflictCase>('conflict_cases').where('tenantId', '==', tenantId).limit(200).get(),
    db.collection<ChannelRestrictionRequest>('channel_restriction_requests').where('tenantId', '==', tenantId).limit(200).get(),
    db.collection<MarketPlaybook>('market_playbooks').where('tenantId', '==', tenantId).limit(20).get(),
    db.collection<WorkflowRun>('workflow_runs').where('tenantId', '==', tenantId).limit(100).get(),
    db.collection<WorkflowStepLog>('workflow_step_logs').where('tenantId', '==', tenantId).limit(300).get(),
    db.collection<LeadAccount>('leads_accounts').where('tenantId', '==', tenantId).limit(200).get(),
    db.collection<ImportBatch>('import_batches').where('tenantId', '==', tenantId).limit(100).get(),
    db.collection<ImportQuarantineRow>('import_quarantine_rows').where('tenantId', '==', tenantId).limit(200).get(),
    db.collection<AuditLog>('audit_logs').where('tenantId', '==', tenantId).limit(200).get(),
    db.collection<Membership>('memberships').where('tenantId', '==', tenantId).limit(100).get(),
    effectivePermissions.canManageMailAuth
      ? db.collection<MailNotificationLog>('mail_notifications').where('tenantId', '==', tenantId).limit(40).get()
      : Promise.resolve({ docs: [], empty: true }),
  ]);

  if ((!tenant.officialDomain || LEGACY_DEFAULT_DOMAINS.has(tenant.officialDomain)) && mailSyncConfig.officialDomain === DEFAULT_OFFICIAL_DOMAIN) {
    await db.collection<Tenant>('tenants').doc(tenantId).update({
      officialDomain: DEFAULT_OFFICIAL_DOMAIN,
    });
    tenant = { ...tenant, officialDomain: DEFAULT_OFFICIAL_DOMAIN };
  }

  const mfaEnrolled = Boolean(mfaDoc.exists && mfaDoc.data()?.verified);
  const filterProp = <T extends { propertyId: string }>(items: T[]) =>
    items.filter((x) => hasPropertyAccess(activeMembership, x.propertyId));

  const visibleProperties = propsSnap.docs
    .map((d) => d.data()!)
    .filter((p) => hasPropertyAccess(activeMembership, p.id));

  const visibleRuns = filterProp(runsSnap.docs.map((d) => d.data()!)).sort((a, b) =>
    b.startedAt.localeCompare(a.startedAt)
  );
  const visibleRunIds = new Set(visibleRuns.map((r) => r.id));

  return {
    initialized: true,
    tenant,
    membership: activeMembership,
    effectivePermissions,
    rolePackages,
    memberships: effectivePermissions.canManageRolePackages
      ? tenantMembersSnap.docs.map((d) => d.data()!).sort((a, b) => a.displayName.localeCompare(b.displayName))
      : [activeMembership],
    mailSyncConfig: effectivePermissions.canManageMailAuth ? mailSyncConfig : undefined,
    mailNotifications: effectivePermissions.canManageMailAuth
      ? mailLogsSnap.docs.map((d) => d.data()!).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : [],
    mfaEnrolled,
    properties: visibleProperties,
    fxRates: fxSnap.docs.map((d) => d.data()!),
    channels: filterProp(channelsSnap.docs.map((d) => d.data()!)),
    pipelines: filterProp(pipelinesSnap.docs.map((d) => d.data()!)),
    ratePlans: filterProp(plansSnap.docs.map((d) => d.data()!)),
    conflicts: filterProp(conflictsSnap.docs.map((d) => d.data()!)).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    ),
    restrictionRequests: filterProp(reqsSnap.docs.map((d) => d.data()!)),
    playbooks: playbooksSnap.docs.map((d) => d.data()!).sort((a, b) => a.nameEn.localeCompare(b.nameEn)),
    workflowRuns: visibleRuns,
    workflowStepLogs: stepsSnap.docs
      .map((d) => d.data()!)
      .filter((s) => visibleRunIds.has(s.runId))
      .sort((a, b) => a.stepIndex - b.stepIndex),
    leads: filterProp(leadsSnap.docs.map((d) => d.data()!)).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    ),
    importBatches: filterProp(batchesSnap.docs.map((d) => d.data()!)).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    ),
    quarantineRows: filterProp(quarantineSnap.docs.map((d) => d.data()!)),
    auditLogs: effectivePermissions.canViewAuditLog
      ? auditsSnap.docs.map((d) => d.data()!).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : [],
  };
}

export async function createPropertyInTenant(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  actorUid: string,
  input: {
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
  }
) {
  assertPackagePermission(membership, 'canManageProperties', 'FORBIDDEN');
  const now = new Date().toISOString();
  const propId = `${tenant.id}_prop_${crypto.randomBytes(4).toString('hex')}`;
  const prop: Property = {
    id: propId,
    tenantId: tenant.id,
    code: input.code.toUpperCase(),
    nameEn: input.nameEn,
    nameAr: input.nameAr,
    cityEn: input.cityEn,
    cityAr: input.cityAr,
    totalRooms: input.totalRooms,
    occupiedRooms: Math.min(input.occupiedRooms, input.totalRooms),
    baseCurrency: input.baseCurrency,
    variableCostPerRoomMinor: parseMajorStringToMinor(input.variableCostPerRoomMajor),
    barDefaultMinor: parseMajorStringToMinor(input.barDefaultMajor),
    minFbFloorMinor: 3_000_000,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
    updatedAt: now,
  };
  await db.collection<Property>('properties').doc(propId).set(prop);

  const chId = `${propId}_ch_direct`;
  const ch: Channel = {
    id: chId,
    tenantId: tenant.id,
    propertyId: propId,
    code: 'DIRECT_WEB',
    nameEn: 'Brand Direct Booking Engine',
    nameAr: 'محرك الحجز المباشر',
    category: 'DIRECT',
    commissionBps: 0,
    paymentFeeBps: 180,
    acqCostCapBps: 700,
    status: 'OPEN',
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  };
  await db.collection<Channel>('channels').doc(chId).set(ch);

  const pipId = `${propId}_pip_direct`;
  const pip: Pipeline = {
    id: pipId,
    tenantId: tenant.id,
    propertyId: propId,
    channelId: chId,
    code: `${prop.code}-DIRECT`,
    nameEn: `${prop.nameEn} Direct BAR`,
    nameAr: `${prop.nameAr} السعر الأساسي المباشر`,
    marketSegment: 'GULF_EU_LEISURE',
    currency: prop.baseCurrency,
    avgRoomRevMinor: prop.barDefaultMinor,
    avgFbRevMinor: Math.floor(prop.barDefaultMinor / 6),
    campaignCostMinor: 20_000,
    isSpecialRatePipeline: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  };
  await db.collection<Pipeline>('pipelines').doc(pipId).set(pip);

  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid,
    actorRole: membership.role,
    actionType: 'PROPERTY_CREATED',
    entityType: 'property',
    entityId: propId,
    summaryEn: `Added property ${prop.nameEn} (${prop.code}).`,
    summaryAr: `تمت إضافة فندق ${prop.nameAr} (${prop.code}).`,
    mfaVerified: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  });

  return { property: prop, channel: ch, pipeline: pip };
}

export async function switchOwnerSandboxRole(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  actorUid: string,
  nextRole: RoleCode
) {
  if (tenant.ownerUid !== actorUid) {
    throw new ApiError(403, 'OWNER_ONLY', 'Only the tenant owner can switch sandbox membership role');
  }
  const prevRole = membership.role;
  const defPkg = DEFAULT_ROLE_PACKAGES[nextRole];
  await db.collection<Membership>('memberships').doc(membership.id).update({
    role: nextRole,
    rolePackageId: `${tenant.id}_pkg_${nextRole.toLowerCase()}`,
    rolePackageNameEn: defPkg.nameEn,
    rolePackageNameAr: defPkg.nameAr,
    permissions: { ...defPkg.permissions },
    updatedAt: new Date().toISOString(),
  });
  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid,
    actorRole: prevRole,
    actionType: 'SANDBOX_ROLE_SWITCHED',
    entityType: 'membership',
    entityId: membership.id,
    summaryEn: `Tenant owner switched active role from ${prevRole} to ${nextRole}.`,
    summaryAr: `قام مالك المجموعة بتبديل الدور الفعلي من ${prevRole} إلى ${nextRole}.`,
    mfaVerified: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  });
  return { role: nextRole };
}
