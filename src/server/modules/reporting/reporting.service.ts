import { computeNetContribution } from '../../../shared/engine';
import { applyBps, convertCurrencyMinor, ratioBps, resolveFxRateMicros, roundHalfUpDiv } from '../../../shared/money';
import type {
  Channel,
  ChannelRestrictionRequest,
  ConflictCase,
  CurrencyCode,
  FxRate,
  Membership,
  Pipeline,
  Property,
  PropertyCommandSummary,
  RatePlan,
  Tenant,
} from '../../../shared/types';
import type { DbAdapter } from '../../core/dbTypes';
import { ApiError } from '../../core/httpUtils';
import { assertPackagePermission, hasPropertyAccess } from '../../core/permissions';
import { appendAuditLog } from '../audit/audit.service';

export async function updateFxSnapshot(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  actorUid: string,
  input: {
    baseCurrency: CurrencyCode;
    quoteCurrency: CurrencyCode;
    rateMicros: number;
    effectiveDate: string;
    source: string;
  }
) {
  assertPackagePermission(membership, 'canManageFxRates', 'FORBIDDEN');
  const fxId = `${tenant.id}_fx_${input.baseCurrency.toLowerCase()}_${input.quoteCurrency.toLowerCase()}`;
  const fx: FxRate = {
    id: fxId,
    tenantId: tenant.id,
    baseCurrency: input.baseCurrency,
    quoteCurrency: input.quoteCurrency,
    rateMicros: input.rateMicros,
    effectiveDate: input.effectiveDate,
    source: input.source,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  };
  await db.collection<FxRate>('fx_rates').doc(fxId).set(fx);
  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid,
    actorRole: membership.role,
    actionType: 'FX_SNAPSHOT_UPDATED',
    entityType: 'fx_rate',
    entityId: fxId,
    summaryEn: `Updated FX snapshot ${input.baseCurrency}/${input.quoteCurrency} = ${input.rateMicros} micros.`,
    summaryAr: `تحديث سعر الصرف ${input.baseCurrency}/${input.quoteCurrency} = ${input.rateMicros} ميكرو.`,
    mfaVerified: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  });
  return { fxRate: fx };
}

export async function buildCommandCenterReport(
  db: DbAdapter,
  tenantId: string,
  reportingCurrency: CurrencyCode,
  membership?: Membership
): Promise<{ reportingCurrency: CurrencyCode; properties: PropertyCommandSummary[] }> {
  const [propsSnap, fxSnap, channelsSnap, pipelinesSnap, plansSnap, conflictsSnap, reqsSnap] =
    await Promise.all([
      db.collection<Property>('properties').where('tenantId', '==', tenantId).limit(50).get(),
      db.collection<FxRate>('fx_rates').where('tenantId', '==', tenantId).limit(50).get(),
      db.collection<Channel>('channels').where('tenantId', '==', tenantId).limit(100).get(),
      db.collection<Pipeline>('pipelines').where('tenantId', '==', tenantId).limit(100).get(),
      db.collection<RatePlan>('rate_plans').where('tenantId', '==', tenantId).limit(200).get(),
      db.collection<ConflictCase>('conflict_cases').where('tenantId', '==', tenantId).limit(200).get(),
      db
        .collection<ChannelRestrictionRequest>('channel_restriction_requests')
        .where('tenantId', '==', tenantId)
        .limit(200)
        .get(),
    ]);

  const fxRates = fxSnap.docs.map((d) => d.data()!);
  const channels = channelsSnap.docs.map((d) => d.data()!);
  const pipelines = pipelinesSnap.docs.map((d) => d.data()!);
  const ratePlans = plansSnap.docs.map((d) => d.data()!);
  const conflicts = conflictsSnap.docs.map((d) => d.data()!);
  const restrictions = reqsSnap.docs.map((d) => d.data()!);

  const visiblePropDocs = membership
    ? propsSnap.docs.filter((pDoc) => hasPropertyAccess(membership, pDoc.data()!.id))
    : propsSnap.docs;

  const summaries: PropertyCommandSummary[] = visiblePropDocs.map((pDoc) => {
    const property = pDoc.data()!;
    const propChannels = channels.filter((c) => c.propertyId === property.id);
    const propPipelines = pipelines.filter((p) => p.propertyId === property.id);
    const propPlans = ratePlans.filter((r) => r.propertyId === property.id);
    const propConflicts = conflicts.filter(
      (c) =>
        c.propertyId === property.id &&
        (c.status === 'OPEN' || c.status === 'BLOCKED_PROFIT' || c.status === 'ESCALATED_RGM')
    );
    const propPendingRgm = restrictions.filter(
      (r) => r.propertyId === property.id && r.status === 'PENDING_RGM'
    );

    const { rateMicros: fxRateMicros, effectiveDate: fxEffectiveDate } = resolveFxRateMicros(
      property.baseCurrency,
      reportingCurrency,
      fxRates
    );

    const occupancyBps =
      property.totalRooms > 0 ? ratioBps(property.occupiedRooms, property.totalRooms) : 0;

    let totalNetRoomRevBase = 0;
    let totalGrossOperatingProfitBase = 0;
    let totalGrossRevBase = 0;
    let totalAcqCostBase = 0;

    const pipelineScorecards = propPipelines.map((pip) => {
      const ch = propChannels.find((c) => c.id === pip.channelId) || {
        id: pip.channelId,
        tenantId,
        propertyId: property.id,
        code: 'UNKNOWN',
        nameEn: 'Channel',
        nameAr: 'قناة',
        category: 'DIRECT' as const,
        commissionBps: 0,
        paymentFeeBps: 0,
        acqCostCapBps: 1000,
        status: 'OPEN' as const,
        ownerUid: property.ownerUid,
        memberUids: property.memberUids,
      };

      const commission = applyBps(pip.avgRoomRevMinor, ch.commissionBps);
      const payFee = applyBps(pip.avgRoomRevMinor + pip.avgFbRevMinor, ch.paymentFeeBps);
      const acqCost = commission + payFee + pip.campaignCostMinor;
      const net = computeNetContribution({
        roomRevMinor: pip.avgRoomRevMinor,
        fbRevMinor: pip.avgFbRevMinor,
        commissionMinor: commission,
        paymentFeeMinor: payFee,
        campaignCostMinor: pip.campaignCostMinor,
        variableRoomCostMinor: property.variableCostPerRoomMinor,
        displacedProfitMinor: 0,
      });

      const pipInPropBase = convertCurrencyMinor(
        net.grossRevenueMinor,
        pip.currency,
        property.baseCurrency,
        fxRates
      ).convertedMinor;
      const netInPropBase = convertCurrencyMinor(
        net.netContributionMinor,
        pip.currency,
        property.baseCurrency,
        fxRates
      ).convertedMinor;
      const acqInPropBase = convertCurrencyMinor(
        acqCost,
        pip.currency,
        property.baseCurrency,
        fxRates
      ).convertedMinor;
      const roomNetInPropBase = convertCurrencyMinor(
        pip.avgRoomRevMinor - commission - payFee - pip.campaignCostMinor,
        pip.currency,
        property.baseCurrency,
        fxRates
      ).convertedMinor;

      totalGrossRevBase += pipInPropBase;
      totalNetRoomRevBase += roomNetInPropBase;
      totalGrossOperatingProfitBase += netInPropBase;
      totalAcqCostBase += acqInPropBase;

      return {
        pipeline: pip,
        channel: ch,
        grossRevMinor: convertCurrencyMinor(net.grossRevenueMinor, pip.currency, reportingCurrency, fxRates).convertedMinor,
        netContributionMinor: convertCurrencyMinor(net.netContributionMinor, pip.currency, reportingCurrency, fxRates).convertedMinor,
        acqCostBps: ratioBps(acqCost, net.grossRevenueMinor),
        status: ch.status,
      };
    });

    const divisorPipelines = Math.max(1, propPipelines.length);
    const avgNetRoomPerOccupied = roundHalfUpDiv(BigInt(totalNetRoomRevBase), BigInt(divisorPipelines));
    const avgGopPerOccupied = roundHalfUpDiv(BigInt(totalGrossOperatingProfitBase), BigInt(divisorPipelines));

    const netRevparBase = applyBps(avgNetRoomPerOccupied, occupancyBps);
    const gopparBase = applyBps(avgGopPerOccupied, occupancyBps);

    const netRevparMinor = convertCurrencyMinor(netRevparBase, property.baseCurrency, reportingCurrency, fxRates).convertedMinor;
    const gopparMinor = convertCurrencyMinor(gopparBase, property.baseCurrency, reportingCurrency, fxRates).convertedMinor;

    const unsoldAllotmentRooms = propPlans
      .filter((rp) => rp.isSpecialRate && rp.status === 'ACTIVE')
      .reduce((acc, rp) => acc + Math.max(0, rp.fences.allotmentCap - rp.fences.roomsSold), 0);

    return {
      property,
      reportingCurrency,
      fxRateMicros,
      fxEffectiveDate,
      occupancyBps,
      netRevparMinor,
      gopparMinor,
      channelAcqCostBps: ratioBps(totalAcqCostBase, totalGrossRevBase),
      activeConflictsCount: propConflicts.length,
      pendingRgmCount: propPendingRgm.length,
      unsoldAllotmentRooms,
      pipelineScorecards,
    };
  });

  return { reportingCurrency, properties: summaries };
}
