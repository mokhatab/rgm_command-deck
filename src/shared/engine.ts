import { applyBps, ratioBps } from './money';
import type {
  Channel,
  ConflictMathSnapshot,
  CurrencyCode,
  NetContributionBreakdown,
  NetContributionInput,
  Pipeline,
  Property,
  RatePlanFences,
} from './types';

/**
 * Deterministic Net Contribution formula:
 * Net Contribution = (Room Rev + F&B / Event Rev)
 *   - (Commission + Payment Fees + Campaign Cost + Variable Room Cost + Displaced Profit)
 *
 * All values are integer minor units.
 */
export function computeNetContribution(input: NetContributionInput): NetContributionBreakdown {
  const grossRevenueMinor = input.roomRevMinor + input.fbRevMinor;
  const totalDeductionsMinor =
    input.commissionMinor +
    input.paymentFeeMinor +
    input.campaignCostMinor +
    input.variableRoomCostMinor +
    input.displacedProfitMinor;
  const netContributionMinor = grossRevenueMinor - totalDeductionsMinor;

  return {
    ...input,
    grossRevenueMinor,
    totalDeductionsMinor,
    netContributionMinor,
  };
}

export interface SpecialRateEvaluationInput {
  property: Property;
  proposedPipeline: Pipeline;
  proposedChannel: Channel;
  competingPipeline: Pipeline;
  competingChannel: Channel;
  currency: CurrencyCode;
  barReferenceMinor: number;
  proposedRateMinor: number;
  allowedVarianceBps: number;
  isSpecialRate: boolean;
  fences: Partial<RatePlanFences>;
  checkInDate: string;
  checkOutDate: string;
  rooms: number;
  nights: number;
  fbRevMinor: number;
  campaignCostMinor: number;
  competingAdrMinor?: number;
  competingFbRevMinor?: number;
  competingCampaignCostMinor?: number;
  fxSnapshotDate: string;
  fxRatesUsed: Record<CurrencyCode, number>;
}

export interface SpecialRateEvaluationResult {
  opensConflict: boolean;
  blockedAutoApproval: boolean;
  recommendedStatus: 'CLEAR' | 'OPEN' | 'BLOCKED_PROFIT';
  fenceViolations: string[];
  mathSnapshot: ConflictMathSnapshot;
}

/**
 * Executes the deterministic 3-step governance check:
 * 1) Mandatory Special-Rate Fencing Check
 * 2) Net-Contribution & Displacement Scoring in integer minor units
 * 3) Conflict Case & Block Decision
 */
export function evaluateSpecialRate(input: SpecialRateEvaluationInput): SpecialRateEvaluationResult {
  const fenceViolations: string[] = [];
  const f = input.fences;

  // Step 1: Mandatory Special-Rate Fencing Check
  if (input.isSpecialRate) {
    if (
      !f.pipelineId ||
      !f.marketSegment ||
      !f.validFrom ||
      !f.validTo ||
      typeof f.allotmentCap !== 'number' ||
      typeof f.minStay !== 'number' ||
      typeof f.nonPublicFlag !== 'boolean' ||
      typeof f.cutoffReleaseDays !== 'number'
    ) {
      fenceViolations.push('MISSING_FENCE_METADATA');
    }

    if (f.pipelineId && f.pipelineId !== input.proposedPipeline.id && f.pipelineId !== input.proposedPipeline.code) {
      fenceViolations.push('PIPELINE_FENCE_MISMATCH');
    }

    if (f.validFrom && f.validTo) {
      if (input.checkInDate < f.validFrom || input.checkOutDate > f.validTo) {
        fenceViolations.push('OUTSIDE_VALID_DATES');
      }
    }

    if (typeof f.allotmentCap === 'number') {
      const alreadySold = typeof f.roomsSold === 'number' ? f.roomsSold : 0;
      if (alreadySold + input.rooms > f.allotmentCap || f.allotmentCap <= 0) {
        fenceViolations.push('ALLOTMENT_CAP_EXCEEDED');
      }
    }

    if (typeof f.minStay === 'number' && input.nights < f.minStay) {
      fenceViolations.push('MIN_STAY_BREACH');
    }

    if (f.marketSegment === 'LONG_STAY' && (typeof f.minStay !== 'number' || f.minStay < 14)) {
      fenceViolations.push('LONG_STAY_FENCE_UNDER_14');
    }

    if (
      (f.marketSegment === 'B2B_TRAVEL_AGENCIES' || input.proposedChannel.category === 'B2B') &&
      f.nonPublicFlag !== true
    ) {
      fenceViolations.push('PUBLIC_EXPOSURE_ON_NET_RATE');
    }

    if (typeof f.cutoffReleaseDays === 'number' && f.cutoffReleaseDays <= 0) {
      fenceViolations.push('INVALID_CUTOFF_RELEASE_DAYS');
    }

    if (f.marketSegment === 'WEDDINGS_SOCIAL') {
      const floor = f.minFbSpendMinor ?? input.property.minFbFloorMinor;
      if (input.fbRevMinor < floor) {
        fenceViolations.push('MIN_FB_FLOOR_BREACH');
      }
    }
  }

  // BAR variance check
  const barDiscountMinor = Math.max(0, input.barReferenceMinor - input.proposedRateMinor);
  const barDiscountBps = ratioBps(barDiscountMinor, input.barReferenceMinor);
  if (input.isSpecialRate && barDiscountBps > input.allowedVarianceBps) {
    fenceViolations.push('BAR_VARIANCE_EXCEEDED');
  }

  // Step 2: Net-Contribution & Displacement Scoring
  const roomNights = input.rooms * input.nights;
  const variableRoomCostMinor = input.property.variableCostPerRoomMinor * roomNights;

  const competingRoomRevMinor = (input.competingAdrMinor ?? input.barReferenceMinor) * roomNights;
  const competingFbRevMinor = input.competingFbRevMinor ?? input.competingPipeline.avgFbRevMinor * input.rooms;
  const competingCommissionMinor = applyBps(competingRoomRevMinor, input.competingChannel.commissionBps);
  const competingPaymentFeeMinor = applyBps(
    competingRoomRevMinor + competingFbRevMinor,
    input.competingChannel.paymentFeeBps
  );
  const competingCampaignCostMinor =
    input.competingCampaignCostMinor ?? input.competingPipeline.campaignCostMinor;

  const competingStandalone = computeNetContribution({
    roomRevMinor: competingRoomRevMinor,
    fbRevMinor: competingFbRevMinor,
    commissionMinor: competingCommissionMinor,
    paymentFeeMinor: competingPaymentFeeMinor,
    campaignCostMinor: competingCampaignCostMinor,
    variableRoomCostMinor,
    displacedProfitMinor: 0,
  });

  // Peak / high-occupancy displacement factor: if property occupancy >= 75% (7500 bps)
  // or competing pipeline is Direct/Leisure peak, displaced profit = competing standalone contribution.
  const occupancyBps =
    input.property.totalRooms > 0
      ? ratioBps(input.property.occupiedRooms, input.property.totalRooms)
      : 0;
  const displacementRatioBps =
    occupancyBps >= 8000 ? 10000 : occupancyBps >= 6500 ? 7500 : 4000;
  const displacedProfitMinor = Math.max(
    0,
    applyBps(competingStandalone.netContributionMinor, displacementRatioBps)
  );

  const proposedRoomRevMinor = input.proposedRateMinor * roomNights;
  const proposedCommissionMinor = applyBps(proposedRoomRevMinor, input.proposedChannel.commissionBps);
  const proposedPaymentFeeMinor = applyBps(
    proposedRoomRevMinor + input.fbRevMinor,
    input.proposedChannel.paymentFeeBps
  );

  const proposed = computeNetContribution({
    roomRevMinor: proposedRoomRevMinor,
    fbRevMinor: input.fbRevMinor,
    commissionMinor: proposedCommissionMinor,
    paymentFeeMinor: proposedPaymentFeeMinor,
    campaignCostMinor: input.campaignCostMinor,
    variableRoomCostMinor,
    displacedProfitMinor,
  });

  const profitDeltaMinor = proposed.netContributionMinor - competingStandalone.netContributionMinor;
  const hasProfitLoss = proposed.netContributionMinor < 0 || profitDeltaMinor < 0;
  const opensConflict = fenceViolations.length > 0 || hasProfitLoss;
  const blockedAutoApproval = hasProfitLoss || fenceViolations.length > 0;

  return {
    opensConflict,
    blockedAutoApproval,
    recommendedStatus: hasProfitLoss ? 'BLOCKED_PROFIT' : opensConflict ? 'OPEN' : 'CLEAR',
    fenceViolations,
    mathSnapshot: {
      proposed,
      competing: competingStandalone,
      profitDeltaMinor,
      proposedAdrMinor: input.proposedRateMinor,
      barReferenceMinor: input.barReferenceMinor,
      barDiscountBps,
      nights: input.nights,
      rooms: input.rooms,
      checkInDate: input.checkInDate,
      checkOutDate: input.checkOutDate,
      fxSnapshotDate: input.fxSnapshotDate,
      fxRatesUsed: input.fxRatesUsed,
    },
  };
}
