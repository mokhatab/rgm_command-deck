import crypto from 'node:crypto';
import { evaluateSpecialRate } from '../../../shared/engine';
import { parseMajorStringToMinor } from '../../../shared/money';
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
  MarketPlaybook,
  Membership,
  Pipeline,
  Property,
  RatePlan,
  RoleCode,
  Tenant,
  WorkflowRun,
  WorkflowStepLog,
} from '../../../shared/types';
import type { VerifiedIdentity } from '../../core/authMiddleware';
import type { DbAdapter } from '../../core/dbTypes';
import { ApiError } from '../../core/httpUtils';
import { appendAuditLog } from '../audit/audit.service';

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

  if (!existingMemberships.empty) {
    const first = existingMemberships.docs[0].data()!;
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

  const membership: Membership = {
    id: `${tenantId}_${identity.uid}`,
    tenantId,
    uid: identity.uid,
    displayName: identity.name || identity.email || 'Regional GM',
    role: 'REGIONAL_GM',
    propertyIds: [propCairo.id, propRedSea.id, propAlex.id],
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

  const evalResult = evaluateSpecialRate({
    property: propCairo,
    proposedPipeline: pipelines[1],
    proposedChannel: channels[2],
    competingPipeline: pipelines[0],
    competingChannel: channels[0],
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
    proposedPipelineId: pipelines[1].id,
    competingPipelineId: pipelines[0].id,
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
    channelId: channels[3].id,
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

  await appendAuditLog(db, {
    tenantId,
    actorUid: identity.uid,
    actorRole: 'REGIONAL_GM',
    actionType: 'TENANT_PORTFOLIO_BOOTSTRAPPED',
    entityType: 'tenant',
    entityId: tenantId,
    summaryEn: `Initialized 3-property portfolio (${tenant.nameEn}) with 5 market playbooks and FX snapshots.`,
    summaryAr: `تمت تهيئة محفظة ٣ فنادق (${tenant.nameAr}) مع ٥ خطط توسع ولقطات أسعار الصرف.`,
    mfaVerified: false,
    ownerUid: identity.uid,
    memberUids,
    afterSnapshot: { propertyCount: 3, playbookCount: 5, conflictId },
  });

  return { tenant, seeded: true };
}

export async function getWorkspaceSnapshot(db: DbAdapter, uid: string, requestedTenantId?: string) {
  const memSnap = await db.collection<Membership>('memberships').where('uid', '==', uid).limit(20).get();
  const allMemberships = memSnap.docs.map((d) => d.data()!);

  if (allMemberships.length === 0) {
    return { initialized: false, tenants: [], mfaEnrolled: false };
  }

  const activeMembership =
    (requestedTenantId ? allMemberships.find((m) => m.tenantId === requestedTenantId) : undefined) ||
    allMemberships[0];

  const tenantId = activeMembership.tenantId;
  const tenantDoc = await db.collection<Tenant>('tenants').doc(tenantId).get();
  if (!tenantDoc.exists || !tenantDoc.data()) {
    throw new ApiError(404, 'TENANT_NOT_FOUND');
  }

  const mfaDoc = await db.collection<MfaEnrollmentDoc>('mfa_enrollments').doc(uid).get();
  const mfaEnrolled = Boolean(mfaDoc.exists && mfaDoc.data()?.verified);

  const [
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
  ] = await Promise.all([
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
    db.collection<Membership>('memberships').where('tenantId', '==', tenantId).limit(50).get(),
  ]);

  return {
    initialized: true,
    tenant: tenantDoc.data(),
    membership: activeMembership,
    memberships: tenantMembersSnap.docs.map((d) => d.data()!),
    mfaEnrolled,
    properties: propsSnap.docs.map((d) => d.data()!),
    fxRates: fxSnap.docs.map((d) => d.data()!),
    channels: channelsSnap.docs.map((d) => d.data()!),
    pipelines: pipelinesSnap.docs.map((d) => d.data()!),
    ratePlans: plansSnap.docs.map((d) => d.data()!),
    conflicts: conflictsSnap.docs.map((d) => d.data()!).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    restrictionRequests: reqsSnap.docs.map((d) => d.data()!),
    playbooks: playbooksSnap.docs.map((d) => d.data()!).sort((a, b) => a.nameEn.localeCompare(b.nameEn)),
    workflowRuns: runsSnap.docs.map((d) => d.data()!).sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    workflowStepLogs: stepsSnap.docs.map((d) => d.data()!).sort((a, b) => a.stepIndex - b.stepIndex),
    leads: leadsSnap.docs.map((d) => d.data()!).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    importBatches: batchesSnap.docs.map((d) => d.data()!).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    quarantineRows: quarantineSnap.docs.map((d) => d.data()!),
    auditLogs: auditsSnap.docs.map((d) => d.data()!).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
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
  if (membership.role !== 'REGIONAL_GM' && membership.role !== 'HOTEL_GM') {
    throw new ApiError(403, 'FORBIDDEN', 'Only REGIONAL_GM or HOTEL_GM can add properties');
  }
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
  await db.collection<Membership>('memberships').doc(membership.id).update({
    role: nextRole,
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
