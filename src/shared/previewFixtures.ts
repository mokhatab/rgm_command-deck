import type { Channel, Pipeline, Property } from './types';

export const PREVIEW_PROPERTY: Property = {
  id: 'preview_cai',
  tenantId: 'preview',
  code: 'CAI-NILE',
  nameEn: 'Cairo Nile Palace (Simulator)',
  nameAr: 'قصر النيل القاهرة (محاكي)',
  cityEn: 'Cairo',
  cityAr: 'القاهرة',
  totalRooms: 240,
  occupiedRooms: 204,
  baseCurrency: 'EGP',
  variableCostPerRoomMinor: 165_000,
  barDefaultMinor: 950_000,
  minFbFloorMinor: 4_500_000,
  ownerUid: 'preview',
  memberUids: ['preview'],
  updatedAt: '2026-12-27T00:00:00Z',
};

const prevChDirect: Channel = {
  id: 'prev_ch_direct',
  tenantId: 'preview',
  propertyId: 'preview_cai',
  code: 'DIRECT_WEB',
  nameEn: 'Brand Direct Booking Engine',
  nameAr: 'محرك الحجز المباشر',
  category: 'DIRECT',
  commissionBps: 0,
  paymentFeeBps: 180,
  acqCostCapBps: 700,
  status: 'OPEN',
  ownerUid: 'preview',
  memberUids: ['preview'],
};

const prevChCorp: Channel = {
  id: 'prev_ch_corp',
  tenantId: 'preview',
  propertyId: 'preview_cai',
  code: 'CORP_DESK',
  nameEn: 'Corporate & MICE Special Desk',
  nameAr: 'مكتب الشركات والمؤتمرات',
  category: 'CORPORATE',
  commissionBps: 250,
  paymentFeeBps: 120,
  acqCostCapBps: 850,
  status: 'OPEN',
  ownerUid: 'preview',
  memberUids: ['preview'],
};

export const PREVIEW_CHANNELS: [Channel, Channel] = [prevChDirect, prevChCorp];

const prevPipDirect: Pipeline = {
  id: 'prev_pip_direct',
  tenantId: 'preview',
  propertyId: 'preview_cai',
  channelId: 'prev_ch_direct',
  code: 'CAI-DIRECT-BAR',
  nameEn: 'Cairo Direct Peak Leisure',
  nameAr: 'القاهرة المباشر — ذروة الترفيه',
  marketSegment: 'GULF_EU_LEISURE',
  currency: 'EGP',
  avgRoomRevMinor: 950_000,
  avgFbRevMinor: 140_000,
  campaignCostMinor: 25_000,
  isSpecialRatePipeline: false,
  ownerUid: 'preview',
  memberUids: ['preview'],
};

const prevPipCorp: Pipeline = {
  id: 'prev_pip_corp',
  tenantId: 'preview',
  propertyId: 'preview_cai',
  channelId: 'prev_ch_corp',
  code: 'CAI-CORP-SPECIAL',
  nameEn: 'Corporate RFP Special Rate',
  nameAr: 'سعر خاص للشركات',
  marketSegment: 'EGYPT_CORP_MICE',
  currency: 'EGP',
  avgRoomRevMinor: 640_000,
  avgFbRevMinor: 180_000,
  campaignCostMinor: 15_000,
  isSpecialRatePipeline: true,
  ownerUid: 'preview',
  memberUids: ['preview'],
};

export const PREVIEW_PIPELINES: [Pipeline, Pipeline] = [prevPipDirect, prevPipCorp];

export const PREVIEW_SCORECARDS = [
  {
    pipeline: prevPipDirect,
    channel: prevChDirect,
    grossRevMinor: 1_090_000,
    netContributionMinor: 880_380,
    acqCostBps: 409,
    status: 'OPEN' as const,
  },
  {
    pipeline: prevPipCorp,
    channel: prevChCorp,
    grossRevMinor: 820_000,
    netContributionMinor: 614_160,
    acqCostBps: 498,
    status: 'OPEN' as const,
  },
];
