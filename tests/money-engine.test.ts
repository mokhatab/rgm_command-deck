import { describe, expect, it } from 'vitest';
import { computeNetContribution, evaluateSpecialRate } from '../src/shared/engine';
import { getMessages } from '../src/shared/i18n';
import {
  applyBps,
  convertCurrencyMinor,
  convertMinorWithMicros,
  parseMajorStringToMinor,
  roundHalfUpDiv,
} from '../src/shared/money';
import type { Channel, Pipeline, Property } from '../src/shared/types';

describe('Fixed-Precision Currency & FX Engine', () => {
  it('avoids floating point rounding drift on minor units and FX micros', () => {
    expect(parseMajorStringToMinor('19.99')).toBe(1999);
    expect(parseMajorStringToMinor('1250.005')).toBe(125001);
    expect(parseMajorStringToMinor('-49.505')).toBe(-4951);
    expect(roundHalfUpDiv(5n, 2n)).toBe(3);
    expect(roundHalfUpDiv(-5n, 2n)).toBe(-3);

    expect(convertMinorWithMicros(10_000, 49_500_000)).toBe(495_000);
    expect(applyBps(950_000, 1750)).toBe(166_250);

    const conv = convertCurrencyMinor(10_000, 'USD', 'EUR', []);
    expect(conv.convertedMinor).toBe(9_200);
  });

  it('maintains strict bilingual EN/AR dictionary key parity', () => {
    const en = getMessages('en');
    const ar = getMessages('ar');
    expect(Object.keys(en).sort()).toEqual(Object.keys(ar).sort());
    expect(Object.keys(en.fenceLabels).sort()).toEqual(Object.keys(ar.fenceLabels).sort());
  });
});

describe('Special-Rate Fencing & Net Contribution Displacement Engine', () => {
  const prop: Property = {
    id: 'p1',
    tenantId: 't1',
    code: 'CAI',
    nameEn: 'Cairo',
    nameAr: 'القاهرة',
    cityEn: 'Cairo',
    cityAr: 'القاهرة',
    totalRooms: 100,
    occupiedRooms: 85,
    baseCurrency: 'EGP',
    variableCostPerRoomMinor: 100_000,
    barDefaultMinor: 900_000,
    minFbFloorMinor: 4_000_000,
    ownerUid: 'u1',
    memberUids: ['u1'],
    updatedAt: '2026-01-01',
  };

  const directCh: Channel = {
    id: 'ch_dir',
    tenantId: 't1',
    propertyId: 'p1',
    code: 'DIRECT',
    nameEn: 'Direct',
    nameAr: 'مباشر',
    category: 'DIRECT',
    commissionBps: 0,
    paymentFeeBps: 200,
    acqCostCapBps: 700,
    status: 'OPEN',
    ownerUid: 'u1',
    memberUids: ['u1'],
  };

  const b2bCh: Channel = {
    ...directCh,
    id: 'ch_b2b',
    code: 'B2B',
    category: 'B2B',
    commissionBps: 1500,
  };

  const directPip: Pipeline = {
    id: 'pip_dir',
    tenantId: 't1',
    propertyId: 'p1',
    channelId: 'ch_dir',
    code: 'DIR',
    nameEn: 'Direct',
    nameAr: 'مباشر',
    marketSegment: 'GULF_EU_LEISURE',
    currency: 'EGP',
    avgRoomRevMinor: 900_000,
    avgFbRevMinor: 100_000,
    campaignCostMinor: 10_000,
    isSpecialRatePipeline: false,
    ownerUid: 'u1',
    memberUids: ['u1'],
  };

  const b2bPip: Pipeline = {
    ...directPip,
    id: 'pip_b2b',
    channelId: 'ch_b2b',
    code: 'B2B',
    marketSegment: 'B2B_TRAVEL_AGENCIES',
    isSpecialRatePipeline: true,
  };

  it('computes exact Net Contribution formula and catches fence breaches', () => {
    const net = computeNetContribution({
      roomRevMinor: 500_000,
      fbRevMinor: 100_000,
      commissionMinor: 75_000,
      paymentFeeMinor: 10_000,
      campaignCostMinor: 15_000,
      variableRoomCostMinor: 100_000,
      displacedProfitMinor: 200_000,
    });
    expect(net.grossRevenueMinor).toBe(600_000);
    expect(net.totalDeductionsMinor).toBe(400_000);
    expect(net.netContributionMinor).toBe(200_000);

    const res = evaluateSpecialRate({
      property: prop,
      proposedPipeline: b2bPip,
      proposedChannel: b2bCh,
      competingPipeline: directPip,
      competingChannel: directCh,
      currency: 'EGP',
      barReferenceMinor: 900_000,
      proposedRateMinor: 500_000,
      allowedVarianceBps: 2000,
      isSpecialRate: true,
      fences: {
        pipelineId: b2bPip.id,
        marketSegment: 'B2B_TRAVEL_AGENCIES',
        validFrom: '2026-05-01',
        validTo: '2026-05-10',
        allotmentCap: 5,
        roomsSold: 0,
        minStay: 4,
        nonPublicFlag: false,
        cutoffReleaseDays: 3,
      },
      checkInDate: '2026-05-02',
      checkOutDate: '2026-05-04',
      rooms: 8,
      nights: 2,
      fbRevMinor: 0,
      campaignCostMinor: 20_000,
      fxSnapshotDate: '2026-05-01',
      fxRatesUsed: { EGP: 1_000_000, USD: 49_500_000, EUR: 53_800_000 },
    });

    expect(res.opensConflict).toBe(true);
    expect(res.blockedAutoApproval).toBe(true);
    expect(res.fenceViolations).toContain('ALLOTMENT_CAP_EXCEEDED');
    expect(res.fenceViolations).toContain('MIN_STAY_BREACH');
    expect(res.fenceViolations).toContain('PUBLIC_EXPOSURE_ON_NET_RATE');
    expect(res.fenceViolations).toContain('BAR_VARIANCE_EXCEEDED');
    expect(res.mathSnapshot.profitDeltaMinor).toBeLessThan(0);
  });
});
