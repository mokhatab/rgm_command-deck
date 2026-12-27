import crypto from 'node:crypto';
import { evaluateSpecialRate } from '../../../shared/engine';
import { convertCurrencyMinor, parseMajorStringToMinor, resolveFxRateMicros } from '../../../shared/money';
import type {
  Channel,
  ConflictCase,
  CurrencyCode,
  FxRate,
  Membership,
  Pipeline,
  Property,
  RatePlan,
  Tenant,
} from '../../../shared/types';
import type { DbAdapter } from '../../core/dbTypes';
import { ApiError } from '../../core/httpUtils';
import { assertPackagePermission, assertPropertyAccess } from '../../core/permissions';
import { verifyTotpCode } from '../../core/totp';
import { appendAuditLog } from '../audit/audit.service';

interface MfaEnrollmentDoc {
  uid: string;
  secretBase32: string;
  verified: boolean;
  lastVerifiedAt?: string;
}

export async function evaluateConflictProposal(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  actorUid: string,
  input: {
    propertyId: string;
    proposedPipelineId: string;
    competingPipelineId: string;
    currency: CurrencyCode;
    barReferenceMajor: string;
    proposedRateMajor: string;
    allowedVarianceBps: number;
    isSpecialRate: boolean;
    checkInDate: string;
    checkOutDate: string;
    rooms: number;
    nights: number;
    fbRevMajor: string;
    campaignCostMajor: string;
    fences: {
      pipelineId?: string;
      marketSegment?: string;
      validFrom?: string;
      validTo?: string;
      allotmentCap?: number;
      roomsSold?: number;
      minStay?: number;
      nonPublicFlag?: boolean;
      cutoffReleaseDays?: number;
      minFbSpendMinor?: number;
    };
    persist: boolean;
  }
) {
  assertPackagePermission(membership, 'canEvaluateRates');
  assertPropertyAccess(membership, input.propertyId);

  const [propDoc, propPipDoc, compPipDoc, fxSnap] = await Promise.all([
    db.collection<Property>('properties').doc(input.propertyId).get(),
    db.collection<Pipeline>('pipelines').doc(input.proposedPipelineId).get(),
    db.collection<Pipeline>('pipelines').doc(input.competingPipelineId).get(),
    db.collection<FxRate>('fx_rates').where('tenantId', '==', tenant.id).limit(50).get(),
  ]);

  if (!propDoc.exists || propDoc.data()?.tenantId !== tenant.id) {
    throw new ApiError(404, 'PROPERTY_NOT_FOUND');
  }
  if (
    !propPipDoc.exists ||
    propPipDoc.data()?.tenantId !== tenant.id ||
    !compPipDoc.exists ||
    compPipDoc.data()?.tenantId !== tenant.id
  ) {
    throw new ApiError(404, 'PIPELINE_NOT_FOUND');
  }

  const property = propDoc.data()!;
  const proposedPipeline = propPipDoc.data()!;
  const competingPipeline = compPipDoc.data()!;

  const [propChDoc, compChDoc] = await Promise.all([
    db.collection<Channel>('channels').doc(proposedPipeline.channelId).get(),
    db.collection<Channel>('channels').doc(competingPipeline.channelId).get(),
  ]);
  if (!propChDoc.exists || !compChDoc.exists) {
    throw new ApiError(404, 'CHANNEL_NOT_FOUND');
  }

  const fxRates = fxSnap.docs.map((x) => x.data()!);
  const { rateMicros: usdRate, effectiveDate } = resolveFxRateMicros('USD', 'EGP', fxRates);
  const { rateMicros: eurRate } = resolveFxRateMicros('EUR', 'EGP', fxRates);

  const barRefPropMinor = convertCurrencyMinor(
    parseMajorStringToMinor(input.barReferenceMajor),
    input.currency,
    property.baseCurrency,
    fxRates
  ).convertedMinor;
  const proposedRatePropMinor = convertCurrencyMinor(
    parseMajorStringToMinor(input.proposedRateMajor),
    input.currency,
    property.baseCurrency,
    fxRates
  ).convertedMinor;
  const fbRevPropMinor = convertCurrencyMinor(
    parseMajorStringToMinor(input.fbRevMajor),
    input.currency,
    property.baseCurrency,
    fxRates
  ).convertedMinor;
  const campaignCostPropMinor = convertCurrencyMinor(
    parseMajorStringToMinor(input.campaignCostMajor),
    input.currency,
    property.baseCurrency,
    fxRates
  ).convertedMinor;

  const evalResult = evaluateSpecialRate({
    property,
    proposedPipeline,
    proposedChannel: propChDoc.data()!,
    competingPipeline,
    competingChannel: compChDoc.data()!,
    currency: property.baseCurrency,
    barReferenceMinor: barRefPropMinor,
    proposedRateMinor: proposedRatePropMinor,
    allowedVarianceBps: input.allowedVarianceBps,
    isSpecialRate: input.isSpecialRate,
    fences: input.fences,
    checkInDate: input.checkInDate,
    checkOutDate: input.checkOutDate,
    rooms: input.rooms,
    nights: input.nights,
    fbRevMinor: fbRevPropMinor,
    campaignCostMinor: campaignCostPropMinor,
    fxSnapshotDate: effectiveDate,
    fxRatesUsed: { EGP: 1_000_000, USD: usdRate, EUR: eurRate },
  });

  let conflictCase: ConflictCase | null = null;
  if (input.persist && evalResult.opensConflict) {
    const conflictId = `conf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const ratePlanId = `rp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const rp: RatePlan = {
      id: ratePlanId,
      tenantId: tenant.id,
      propertyId: property.id,
      pipelineId: proposedPipeline.id,
      code: `SR-${Date.now().toString().slice(-4)}`,
      nameEn: `${proposedPipeline.nameEn} Proposal`,
      nameAr: `مقترح ${proposedPipeline.nameAr}`,
      currency: property.baseCurrency,
      barReferenceMinor: barRefPropMinor,
      proposedRateMinor: proposedRatePropMinor,
      allowedVarianceBps: input.allowedVarianceBps,
      isSpecialRate: input.isSpecialRate,
      fences: {
        pipelineId: input.fences.pipelineId || proposedPipeline.id,
        marketSegment: input.fences.marketSegment || proposedPipeline.marketSegment,
        validFrom: input.fences.validFrom || input.checkInDate,
        validTo: input.fences.validTo || input.checkOutDate,
        allotmentCap: input.fences.allotmentCap ?? input.rooms,
        roomsSold: input.fences.roomsSold ?? 0,
        minStay: input.fences.minStay ?? 1,
        nonPublicFlag: Boolean(input.fences.nonPublicFlag),
        cutoffReleaseDays: input.fences.cutoffReleaseDays ?? 3,
        minFbSpendMinor: input.fences.minFbSpendMinor,
      },
      status: evalResult.blockedAutoApproval ? 'QUARANTINED' : 'ACTIVE',
      ownerUid: tenant.ownerUid,
      memberUids: tenant.memberUids,
    };
    await db.collection<RatePlan>('rate_plans').doc(ratePlanId).set(rp);

    conflictCase = {
      id: conflictId,
      tenantId: tenant.id,
      propertyId: property.id,
      ratePlanId,
      proposedPipelineId: proposedPipeline.id,
      competingPipelineId: competingPipeline.id,
      currency: property.baseCurrency,
      status: evalResult.recommendedStatus === 'BLOCKED_PROFIT' ? 'BLOCKED_PROFIT' : 'OPEN',
      fenceViolations: evalResult.fenceViolations,
      mathSnapshot: evalResult.mathSnapshot,
      createdByUid: actorUid,
      createdAt: new Date().toISOString(),
      ownerUid: tenant.ownerUid,
      memberUids: tenant.memberUids,
    };
    await db.collection<ConflictCase>('conflict_cases').doc(conflictId).set(conflictCase);

    await appendAuditLog(db, {
      tenantId: tenant.id,
      actorUid,
      actorRole: membership.role,
      actionType: 'CONFLICT_CASE_OPENED',
      entityType: 'conflict_case',
      entityId: conflictId,
      summaryEn: `Conflict opened (${conflictCase.status}): delta ${evalResult.mathSnapshot.profitDeltaMinor} minor (${property.baseCurrency}), violations: ${evalResult.fenceViolations.join(', ') || 'DISPLACEMENT_LOSS'}.`,
      summaryAr: `فتح حالة نزاع (${conflictCase.status}): فرق الربح ${evalResult.mathSnapshot.profitDeltaMinor} وحدة فرعية.`,
      mfaVerified: false,
      ownerUid: tenant.ownerUid,
      memberUids: tenant.memberUids,
      afterSnapshot: {
        profitDeltaMinor: evalResult.mathSnapshot.profitDeltaMinor,
        violations: evalResult.fenceViolations,
      },
    });
  }

  return { evaluation: evalResult, conflictCase };
}

export async function overrideConflictWithRgmMfa(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  actorUid: string,
  conflictId: string,
  input: { decision: 'APPROVED_OVERRIDE' | 'REJECTED'; reasonNote: string; totpCode: string }
) {
  if (membership.role !== 'REGIONAL_GM') {
    throw new ApiError(
      403,
      'ROLE_FORBIDDEN_RGM_ONLY',
      'Only REGIONAL_GM can override or reject special-rate conflicts'
    );
  }
  const mfaDoc = await db.collection<MfaEnrollmentDoc>('mfa_enrollments').doc(actorUid).get();
  if (!mfaDoc.exists || !mfaDoc.data()?.verified) {
    throw new ApiError(403, 'MFA_ENROLLMENT_REQUIRED', 'Enroll TOTP MFA before approving overrides');
  }
  if (!verifyTotpCode(mfaDoc.data()!.secretBase32, input.totpCode)) {
    throw new ApiError(403, 'MFA_CODE_INVALID', 'Invalid 6-digit MFA code');
  }

  const confDoc = await db.collection<ConflictCase>('conflict_cases').doc(conflictId).get();
  if (!confDoc.exists || confDoc.data()?.tenantId !== tenant.id) {
    throw new ApiError(404, 'CONFLICT_NOT_FOUND');
  }
  const conflict = confDoc.data()!;
  await db.collection<ConflictCase>('conflict_cases').doc(conflict.id).update({
    status: input.decision,
    resolvedByUid: actorUid,
    resolutionNote: input.reasonNote,
  });

  await db.collection<RatePlan>('rate_plans').doc(conflict.ratePlanId).update({
    status: input.decision === 'APPROVED_OVERRIDE' ? 'ACTIVE' : 'RELEASED',
  });

  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid,
    actorRole: 'REGIONAL_GM',
    actionType: `CONFLICT_${input.decision}`,
    entityType: 'conflict_case',
    entityId: conflict.id,
    summaryEn: `REGIONAL_GM MFA decision ${input.decision} on conflict ${conflict.id}: ${input.reasonNote}`,
    summaryAr: `قرار المدير الإقليمي بالمصادقة الثنائية (${input.decision}) للنزاع ${conflict.id}`,
    mfaVerified: true,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
    beforeSnapshot: { status: conflict.status },
    afterSnapshot: { status: input.decision, reasonNote: input.reasonNote },
  });

  return { id: conflict.id, status: input.decision, mfaVerified: true };
}
