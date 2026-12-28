import crypto from 'node:crypto';
import {
  DEFAULT_OFFICIAL_DOMAIN,
  LEGACY_DEFAULT_DOMAINS,
  PRIMARY_ADMIN_EMAIL,
} from '../../../shared/domainDefaults';
import { evaluateSpecialRate } from '../../../shared/engine';
import { parseMajorStringToMinor } from '../../../shared/money';
import {
  buildDefaultRolePackageDocs,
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
  RolePermissions,
  Tenant,
  WorkflowRun,
  WorkflowStepLog,
} from '../../../shared/types';
import type { VerifiedIdentity } from '../../core/authMiddleware';
import type { DbAdapter } from '../../core/dbTypes';
import { ApiError } from '../../core/httpUtils';
import { assertPackagePermission, assertSuperAdminRgm, hasPropertyAccess } from '../../core/permissions';
import { appendAuditLog } from '../audit/audit.service';
import {
  buildDefaultMailSyncConfig,
  dispatchGovernanceNotification,
  getOrInitMailSyncConfig,
  type MailTransportDeps,
} from '../mail/mail.service';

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

const TENANT_MEMBER_SCOPED_COLLECTIONS = [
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

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const nextMonth = new Date(Date.now() + 45 * 86400_000).toISOString().slice(0, 10);
  const in7Days = new Date(Date.now() + 7 * 86400_000).toISOString();

  const tenantId = `ten_${crypto.randomBytes(5).toString('hex')}`;
  const memberUids = [identity.uid];
  const secretHex = crypto.randomBytes(24).toString('hex');

  const tenant: Tenant = {
    id: tenantId,
    nameEn: customNameEn?.trim() || 'Retal View Hotels & Resorts',
    nameAr: customNameAr?.trim() || 'مجموعة فنادق ومنتجعات ريتال فيو',
    baseCurrency: 'EGP',
    officialDomain: DEFAULT_OFFICIAL_DOMAIN,
    webhookSigningKeyHint: `hmac_${secretHex.slice(0, 8)}...`,
    ownerUid: identity.uid,
    memberUids,
    createdAt: now,
  };

  await db.collection<Tenant>('tenants').doc(tenantId).set(tenant);
  await db.collection<WebhookSecretDoc>('webhook_secrets').doc(tenantId).set({
    tenantId,
    secretHex,
    rotatedAt: now,
  });

  const propCairo: Property = {
    id: `${tenantId}_prop_cairo`,
    tenantId,
    code: 'CAI-NILE',
    nameEn: 'Cairo Nile Palace',
    nameAr: 'قصر النيل القاهرة',
    cityEn: 'Cairo',
    cityAr: 'القاهرة',
    totalRooms: 240,
    occupiedRooms: 204,
    baseCurrency: 'EGP',
    variableCostPerRoomMinor: 165_000,
    barDefaultMinor: 950_000,
    minFbFloorMinor: 4_500_000,
    ownerUid: identity.uid,
    memberUids,
    updatedAt: now,
  };

  const propRedSea: Property = {
    id: `${tenantId}_prop_hrg`,
    tenantId,
    code: 'HRG-RIV',
    nameEn: 'Red Sea Riviera Resort',
    nameAr: 'منتجع ريفيرا البحر الأحمر',
    cityEn: 'Hurghada',
    cityAr: 'الغردقة',
    totalRooms: 320,
    occupiedRooms: 176,
    baseCurrency: 'USD',
    variableCostPerRoomMinor: 4_200,
    barDefaultMinor: 21_500,
    minFbFloorMinor: 600_000,
    ownerUid: identity.uid,
    memberUids,
    updatedAt: now,
  };

  const propAlex: Property = {
    id: `${tenantId}_prop_aly`,
    tenantId,
    code: 'ALY-CORN',
    nameEn: 'Alexandria Corniche Grand',
    nameAr: 'جراند كورنيش الإسكندرية',
    cityEn: 'Alexandria',
    cityAr: 'الإسكندرية',
    totalRooms: 160,
    occupiedRooms: 112,
    baseCurrency: 'EGP',
    variableCostPerRoomMinor: 120_000,
    barDefaultMinor: 680_000,
    minFbFloorMinor: 3_000_000,
    ownerUid: identity.uid,
    memberUids,
    updatedAt: now,
  };

  for (const prop of [propCairo, propRedSea, propAlex]) {
    await db.collection<Property>('properties').doc(prop.id).set(prop);
  }

  const rgmDefault = DEFAULT_ROLE_PACKAGES.REGIONAL_GM;
  const membership: Membership = {
    id: `${tenantId}_${identity.uid}`,
    tenantId,
    uid: identity.uid,
    email: identity.email?.toLowerCase(),
    displayName: identity.name || identity.email || 'Regional GM',
    role: 'REGIONAL_GM',
    rolePackageId: `${tenantId}_pkg_regional_gm`,
    rolePackageNameEn: rgmDefault.nameEn,
    rolePackageNameAr: rgmDefault.nameAr,
    permissions: { ...rgmDefault.permissions },
    propertyIds: [propCairo.id, propRedSea.id, propAlex.id],
    status: 'ACTIVE',
    autoSyncedDomain: isOfficialEmailForDomain(identity.email, tenant.officialDomain),
    mfaEnrolled: false,
    ownerUid: identity.uid,
    memberUids,
    updatedAt: now,
  };
  await db.collection<Membership>('memberships').doc(membership.id).set(membership);

  const fxList: FxRate[] = [
    {
      id: `${tenantId}_fx_usd_egp`,
      tenantId,
      baseCurrency: 'USD',
      quoteCurrency: 'EGP',
      rateMicros: 49_500_000,
      effectiveDate: today,
      source: 'CBE Snapshot',
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_fx_eur_egp`,
      tenantId,
      baseCurrency: 'EUR',
      quoteCurrency: 'EGP',
      rateMicros: 53_800_000,
      effectiveDate: today,
      source: 'CBE Snapshot',
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_fx_usd_eur`,
      tenantId,
      baseCurrency: 'USD',
      quoteCurrency: 'EUR',
      rateMicros: 920_000,
      effectiveDate: today,
      source: 'ECB Snapshot',
      ownerUid: identity.uid,
      memberUids,
    },
  ];
  for (const fx of fxList) {
    await db.collection<FxRate>('fx_rates').doc(fx.id).set(fx);
  }

  const channels: Channel[] = [
    {
      id: `${tenantId}_ch_cai_direct`,
      tenantId,
      propertyId: propCairo.id,
      code: 'DIRECT_WEB',
      nameEn: 'Brand Direct Booking Engine',
      nameAr: 'محرك الحجز المباشر',
      category: 'DIRECT',
      commissionBps: 0,
      paymentFeeBps: 180,
      acqCostCapBps: 700,
      status: 'OPEN',
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_ch_cai_ota`,
      tenantId,
      propertyId: propCairo.id,
      code: 'BOOKING_OTA',
      nameEn: 'Global OTA Distribution',
      nameAr: 'قنوات الحجز العالمية OTA',
      category: 'OTA',
      commissionBps: 1750,
      paymentFeeBps: 250,
      acqCostCapBps: 2200,
      status: 'OPEN',
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_ch_cai_corp`,
      tenantId,
      propertyId: propCairo.id,
      code: 'CORP_DESK',
      nameEn: 'Egyptian Corporate & MICE Desk',
      nameAr: 'مكتب الشركات والمؤتمرات المصري',
      category: 'CORPORATE',
      commissionBps: 250,
      paymentFeeBps: 120,
      acqCostCapBps: 850,
      status: 'OPEN',
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_ch_cai_b2b`,
      tenantId,
      propertyId: propCairo.id,
      code: 'B2B_WHOLESALE',
      nameEn: 'B2B Tour Operators & Agencies',
      nameAr: 'شركات السياحة والوكلاء B2B',
      category: 'B2B',
      commissionBps: 1500,
      paymentFeeBps: 150,
      acqCostCapBps: 1800,
      status: 'OPEN',
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_ch_hrg_leisure`,
      tenantId,
      propertyId: propRedSea.id,
      code: 'GULF_EU_LEISURE',
      nameEn: 'Gulf & European Leisure Direct',
      nameAr: 'الترفيه الخليجي والأوروبي المباشر',
      category: 'LEISURE',
      commissionBps: 450,
      paymentFeeBps: 210,
      acqCostCapBps: 1400,
      status: 'OPEN',
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_ch_aly_social`,
      tenantId,
      propertyId: propAlex.id,
      code: 'WEDDINGS_EVENTS',
      nameEn: 'Weddings & Banquet Sales',
      nameAr: 'مبيعات الأفراح والمناسبات',
      category: 'SOCIAL',
      commissionBps: 0,
      paymentFeeBps: 140,
      acqCostCapBps: 600,
      status: 'OPEN',
      ownerUid: identity.uid,
      memberUids,
    },
  ];
  for (const ch of channels) {
    await db.collection<Channel>('channels').doc(ch.id).set(ch);
  }

  const pipelines: Pipeline[] = [
    {
      id: `${tenantId}_pip_cai_direct`,
      tenantId,
      propertyId: propCairo.id,
      channelId: `${tenantId}_ch_cai_direct`,
      code: 'CAI-DIRECT-BAR',
      nameEn: 'Cairo Direct Peak Leisure',
      nameAr: 'القاهرة المباشر — ذروة الترفيه',
      marketSegment: 'GULF_EU_LEISURE',
      currency: 'EGP',
      avgRoomRevMinor: 950_000,
      avgFbRevMinor: 140_000,
      campaignCostMinor: 25_000,
      isSpecialRatePipeline: false,
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_pip_cai_corp`,
      tenantId,
      propertyId: propCairo.id,
      channelId: `${tenantId}_ch_cai_corp`,
      code: 'CAI-CORP-SPECIAL',
      nameEn: 'Cairo Corporate RFP Special',
      nameAr: 'سعر خاص للشركات — القاهرة',
      marketSegment: 'EGYPT_CORP_MICE',
      currency: 'EGP',
      avgRoomRevMinor: 640_000,
      avgFbRevMinor: 180_000,
      campaignCostMinor: 15_000,
      isSpecialRatePipeline: true,
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_pip_cai_b2b`,
      tenantId,
      propertyId: propCairo.id,
      channelId: `${tenantId}_ch_cai_b2b`,
      code: 'CAI-B2B-NET',
      nameEn: 'B2B Wholesale Net Allotment',
      nameAr: 'حصص وكلاء السفر الصافية B2B',
      marketSegment: 'B2B_TRAVEL_AGENCIES',
      currency: 'EGP',
      avgRoomRevMinor: 580_000,
      avgFbRevMinor: 60_000,
      campaignCostMinor: 10_000,
      isSpecialRatePipeline: true,
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_pip_hrg_leisure`,
      tenantId,
      propertyId: propRedSea.id,
      channelId: `${tenantId}_ch_hrg_leisure`,
      code: 'HRG-GULF-EU',
      nameEn: 'Gulf & EU 45-90d Pace Recovery',
      nameAr: 'استرداد الإشغال الخليجي والأوروبي ٤٥-٩٠ يوماً',
      marketSegment: 'GULF_EU_LEISURE',
      currency: 'USD',
      avgRoomRevMinor: 21_500,
      avgFbRevMinor: 4_800,
      campaignCostMinor: 1_100,
      isSpecialRatePipeline: false,
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_pip_aly_social`,
      tenantId,
      propertyId: propAlex.id,
      channelId: `${tenantId}_ch_aly_social`,
      code: 'ALY-WEDDINGS',
      nameEn: 'Corniche Ballroom & Room Block',
      nameAr: 'قاعة الكورنيش وحجوزات الأفراح',
      marketSegment: 'WEDDINGS_SOCIAL',
      currency: 'EGP',
      avgRoomRevMinor: 610_000,
      avgFbRevMinor: 420_000,
      campaignCostMinor: 18_000,
      isSpecialRatePipeline: true,
      ownerUid: identity.uid,
      memberUids,
    },
  ];
  for (const p of pipelines) {
    await db.collection<Pipeline>('pipelines').doc(p.id).set(p);
  }

  const ratePlanCorp: RatePlan = {
    id: `${tenantId}_rp_corp_q1`,
    tenantId,
    propertyId: propCairo.id,
    pipelineId: `${tenantId}_pip_cai_corp`,
    code: 'CORP-EG-2026',
    nameEn: 'Egyptian Energy Corp Special Net',
    nameAr: 'سعر خاص قطاع الطاقة المصري',
    currency: 'EGP',
    barReferenceMinor: 950_000,
    proposedRateMinor: 640_000,
    allowedVarianceBps: 2000,
    isSpecialRate: true,
    fences: {
      pipelineId: `${tenantId}_pip_cai_corp`,
      marketSegment: 'EGYPT_CORP_MICE',
      validFrom: today,
      validTo: nextMonth,
      allotmentCap: 25,
      roomsSold: 12,
      minStay: 2,
      nonPublicFlag: true,
      cutoffReleaseDays: 3,
    },
    status: 'QUARANTINED',
    ownerUid: identity.uid,
    memberUids,
  };

  const ratePlanB2bCutoff: RatePlan = {
    id: `${tenantId}_rp_b2b_cutoff`,
    tenantId,
    propertyId: propCairo.id,
    pipelineId: `${tenantId}_pip_cai_b2b`,
    code: 'B2B-GULF-ALLOT',
    nameEn: 'Riyadh Leisure Tour Operator Allotment',
    nameAr: 'حصة منظم الرحلات — الرياض',
    currency: 'EGP',
    barReferenceMinor: 950_000,
    proposedRateMinor: 780_000,
    allowedVarianceBps: 2000,
    isSpecialRate: true,
    fences: {
      pipelineId: `${tenantId}_pip_cai_b2b`,
      marketSegment: 'B2B_TRAVEL_AGENCIES',
      validFrom: today,
      validTo: new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10),
      allotmentCap: 18,
      roomsSold: 6,
      minStay: 3,
      nonPublicFlag: true,
      cutoffReleaseDays: 5,
    },
    status: 'ACTIVE',
    ownerUid: identity.uid,
    memberUids,
  };

  for (const rp of [ratePlanCorp, ratePlanB2bCutoff]) {
    await db.collection<RatePlan>('rate_plans').doc(rp.id).set(rp);
  }

  const pipCaiDirect = pipelines[0]!;
  const pipCaiCorp = pipelines[1]!;
  const chCaiDirect = channels[0]!;
  const chCaiCorp = channels[2]!;
  const chCaiB2b = channels[3]!;

  const evalResult = evaluateSpecialRate({
    property: propCairo,
    proposedPipeline: pipCaiCorp,
    proposedChannel: chCaiCorp,
    competingPipeline: pipCaiDirect,
    competingChannel: chCaiDirect,
    currency: 'EGP',
    barReferenceMinor: 950_000,
    proposedRateMinor: 640_000,
    allowedVarianceBps: 2000,
    isSpecialRate: true,
    fences: ratePlanCorp.fences,
    checkInDate: today,
    checkOutDate: new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10),
    rooms: 10,
    nights: 3,
    fbRevMinor: 900_000,
    campaignCostMinor: 45_000,
    fxSnapshotDate: today,
    fxRatesUsed: { EGP: 1_000_000, USD: 49_500_000, EUR: 53_800_000 },
  });

  const conflictId = `${tenantId}_conf_corp_peak`;
  const conflict: ConflictCase = {
    id: conflictId,
    tenantId,
    propertyId: propCairo.id,
    ratePlanId: ratePlanCorp.id,
    proposedPipelineId: pipCaiCorp.id,
    competingPipelineId: pipCaiDirect.id,
    currency: 'EGP',
    status: evalResult.recommendedStatus === 'BLOCKED_PROFIT' ? 'BLOCKED_PROFIT' : 'OPEN',
    fenceViolations: evalResult.fenceViolations,
    mathSnapshot: evalResult.mathSnapshot,
    createdByUid: identity.uid,
    createdAt: now,
    ownerUid: identity.uid,
    memberUids,
  };
  await db.collection<ConflictCase>('conflict_cases').doc(conflictId).set(conflict);

  const restrictionReq: ChannelRestrictionRequest = {
    id: `${tenantId}_req_b2b_cap`,
    tenantId,
    propertyId: propCairo.id,
    channelId: chCaiB2b.id,
    conflictId,
    action: 'CAP',
    reasonCode: 'PEAK_DISPLACEMENT_PROTECT',
    reasonNote:
      'Sales requested capping B2B wholesale allotment during Cairo summit week to protect Direct BAR net contribution.',
    currency: 'EGP',
    projectedProfitDeltaMinor: Math.abs(evalResult.mathSnapshot.profitDeltaMinor),
    expiresAt: in7Days,
    status: 'PENDING_RGM',
    requestedByUid: identity.uid,
    requestedByRole: 'SALES_MANAGER',
    ownerUid: identity.uid,
    memberUids,
  };
  await db.collection<ChannelRestrictionRequest>('channel_restriction_requests').doc(restrictionReq.id).set(restrictionReq);

  const playbooks: MarketPlaybook[] = [
    {
      id: `${tenantId}_pb_gulf_eu`,
      tenantId,
      playbookKey: 'GULF_EU_LEISURE',
      nameEn: '1. Gulf & European Leisure',
      nameAr: '١. السياحة الترفيهية الخليجية والأوروبية',
      triggerConditionEn: 'Occupancy pace gap 45–90 days out',
      triggerConditionAr: 'فجوة إشغال قبل ٤٥–٩٠ يوماً من الوصول',
      guardrailEn: 'Auto-pauses campaign if Acquisition Cost % exceeds cap (14%)',
      guardrailAr: 'إيقاف تلقائي للحملة إذا تجاوزت نسبة تكلفة الاستحواذ ١٤٪',
      acqCostCapBps: 1400,
      enabled: true,
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_pb_egypt_corp`,
      tenantId,
      playbookKey: 'EGYPT_CORP_MICE',
      nameEn: '2. Egyptian Corporate & MICE',
      nameAr: '٢. الشركات والمؤتمرات المصرية',
      triggerConditionEn: 'CSV import or inbound RFP webhook (4h SLA)',
      triggerConditionAr: 'استيراد CSV أو طلب عرض أسعار RFP (مهلة ٤ ساعات)',
      guardrailEn: 'Escalates to RGM if special corporate rate clashes with peak dates',
      guardrailAr: 'تصعيد للمدير الإقليمي عند تعارض سعر الشركات مع تواريخ الذروة',
      acqCostCapBps: 900,
      enabled: true,
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_pb_weddings`,
      tenantId,
      playbookKey: 'WEDDINGS_SOCIAL',
      nameEn: '3. Weddings & Social Events',
      nameAr: '٣. حفلات الزفاف والمناسبات الاجتماعية',
      triggerConditionEn: 'Manual or webhook venue + room block inquiry',
      triggerConditionAr: 'استفسار قاعة + حجز غرف عبر الويب هوك أو الإدخال اليدوي',
      guardrailEn: 'Blocks room rate discounts without minimum F&B spend floor',
      guardrailAr: 'حظر خصم الغرف بدون تحقيق الحد الأدنى لإنفاق الأغذية والمشروبات',
      acqCostCapBps: 700,
      enabled: true,
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_pb_long_stay`,
      tenantId,
      playbookKey: 'LONG_STAY',
      nameEn: '4. Long-Stay Extended Accounts',
      nameAr: '٤. الإقامة الطويلة والشركات الممتدة',
      triggerConditionEn: 'Shoulder/low-season occupancy drop below 65%',
      triggerConditionAr: 'انخفاض إشغال الموسم الوسيط عن ٦٥٪',
      guardrailEn: 'Enforces min_stay >= 14 nights fence so rates never undercut nightly BAR',
      guardrailAr: 'فرض قيد min_stay >= ١٤ ليلة حتى لا تقل الأسعار عن السعر الليلي الأساسي',
      acqCostCapBps: 800,
      enabled: true,
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_pb_b2b`,
      tenantId,
      playbookKey: 'B2B_TRAVEL_AGENCIES',
      nameEn: '5. B2B Travel Agencies',
      nameAr: '٥. وكالات السفر والسياحة B2B',
      triggerConditionEn: 'Agency onboarding or allotment cutoff countdown',
      triggerConditionAr: 'تأهيل وكالة سفر أو العد التنازلي لتحرير الحصص',
      guardrailEn: 'Enforces non_public_flag and auto-releases unsold rooms before cutoff',
      guardrailAr: 'إلزامية عدم النشر العام وتحرير الغرف غير المباعة قبل الموعد تلقائياً',
      acqCostCapBps: 1800,
      enabled: true,
      ownerUid: identity.uid,
      memberUids,
    },
  ];
  for (const pb of playbooks) {
    await db.collection<MarketPlaybook>('market_playbooks').doc(pb.id).set(pb);
  }

  const leads: LeadAccount[] = [
    {
      id: `${tenantId}_lead_orion`,
      tenantId,
      propertyId: propCairo.id,
      marketSegment: 'EGYPT_CORP_MICE',
      source: 'WEBHOOK_RFP',
      accountName: 'Orascom Industrial Summit',
      commercialIdOrDomain: 'orascom-ind.com',
      email: 'events@orascom-ind.com',
      requestedNights: 3,
      requestedRooms: 35,
      proposedRateMinor: 690_000,
      currency: 'EGP',
      dedupeStatus: 'UNIQUE',
      slaDueAt: new Date(Date.now() + 4 * 3600_000).toISOString(),
      status: 'SLA_ASSIGNED',
      createdAt: now,
      ownerUid: identity.uid,
      memberUids,
    },
    {
      id: `${tenantId}_lead_gulf`,
      tenantId,
      propertyId: propRedSea.id,
      marketSegment: 'GULF_EU_LEISURE',
      source: 'WHATSAPP_BUSINESS',
      accountName: 'Al-Futtaim Family Escapes',
      commercialIdOrDomain: 'alfuttaim-travel.ae',
      phone: '+971501234567',
      requestedNights: 6,
      requestedRooms: 4,
      proposedRateMinor: 19_500,
      currency: 'USD',
      dedupeStatus: 'UNIQUE',
      status: 'LOCALIZED_OFFER_READY',
      createdAt: now,
      ownerUid: identity.uid,
      memberUids,
    },
  ];
  for (const lead of leads) {
    await db.collection<LeadAccount>('leads_accounts').doc(lead.id).set(lead);
  }

  const defaultRolePackages = buildDefaultRolePackageDocs(tenantId, identity.uid, memberUids, now);
  for (const pkg of defaultRolePackages) {
    await db.collection<RolePackage>('role_packages').doc(pkg.id).set(pkg);
  }

  const defaultMailCfg = buildDefaultMailSyncConfig(tenant, now);
  defaultMailCfg.hasSavedCredentials = Boolean(process.env.MAIL_PASSWORD);
  await db.collection<MailSyncConfigPublic>('mail_sync_configs').doc(tenantId).set(defaultMailCfg);
  await ensurePrimaryAdminMembership(db, tenant);

  await appendAuditLog(db, {
    tenantId,
    actorUid: identity.uid,
    actorRole: 'REGIONAL_GM',
    actionType: 'TENANT_PORTFOLIO_BOOTSTRAPPED',
    entityType: 'tenant',
    entityId: tenantId,
    summaryEn: `Initialized 3-property portfolio (${tenant.nameEn}) with 4 role packages, 5 market playbooks, and FX snapshots.`,
    summaryAr: `تمت تهيئة محفظة ٣ فنادق (${tenant.nameAr}) مع ٤ حزم أدوار و٥ خطط توسع ولقطات أسعار الصرف.`,
    mfaVerified: false,
    ownerUid: identity.uid,
    memberUids,
    afterSnapshot: { propertyCount: 3, rolePackageCount: 4, playbookCount: 5, conflictId },
  });

  return { tenant, seeded: true };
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
