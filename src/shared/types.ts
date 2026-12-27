export type CurrencyCode = 'EGP' | 'USD' | 'EUR';
export type LocaleCode = 'en' | 'ar';
export type RoleCode = 'REGIONAL_GM' | 'HOTEL_GM' | 'SALES_MANAGER' | 'MARKETING_USER';

export type ChannelCategory = 'DIRECT' | 'OTA' | 'B2B' | 'CORPORATE' | 'SOCIAL' | 'LEISURE';
export type ChannelStatus = 'OPEN' | 'RESTRICTED' | 'BARRED';

export type PlaybookKey =
  | 'GULF_EU_LEISURE'
  | 'EGYPT_CORP_MICE'
  | 'WEDDINGS_SOCIAL'
  | 'LONG_STAY'
  | 'B2B_TRAVEL_AGENCIES';

export type ImportType = 'bookings' | 'pnl' | 'leads' | 'rate_sheets';

export type MembershipStatus = 'INVITED' | 'ACTIVE' | 'SUSPENDED';

export interface RolePermissions {
  canViewCommandCenter: boolean;
  canEvaluateRates: boolean;
  canSubmitRestrictions: boolean;
  canApproveRgmGates: boolean;
  canOverrideConflicts: boolean;
  canLaunchPlaybooks: boolean;
  canImportData: boolean;
  canManageWebhooks: boolean;
  canManageFxRates: boolean;
  canManageProperties: boolean;
  canManageRolePackages: boolean;
  canManageMailAuth: boolean;
  canViewAuditLog: boolean;
}

export interface RolePackage {
  id: string;
  tenantId: string;
  key: string;
  baseRole: RoleCode;
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
  isSystemDefault: boolean;
  isSuperAdmin: boolean;
  permissions: RolePermissions;
  updatedAt: string;
  ownerUid: string;
  memberUids: string[];
}

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL: string;
  preferredLocale: LocaleCode;
  preferredCurrency: CurrencyCode;
  activeTenantId?: string;
  updatedAt: string;
}

export interface Tenant {
  id: string;
  nameEn: string;
  nameAr: string;
  baseCurrency: CurrencyCode;
  officialDomain?: string;
  webhookSigningKeyHint: string;
  ownerUid: string;
  memberUids: string[];
  createdAt: string;
}

export interface Property {
  id: string;
  tenantId: string;
  code: string;
  nameEn: string;
  nameAr: string;
  cityEn: string;
  cityAr: string;
  totalRooms: number;
  occupiedRooms: number;
  baseCurrency: CurrencyCode;
  variableCostPerRoomMinor: number;
  barDefaultMinor: number;
  minFbFloorMinor: number;
  ownerUid: string;
  memberUids: string[];
  updatedAt: string;
}

export interface Membership {
  id: string;
  tenantId: string;
  uid: string;
  email?: string;
  displayName: string;
  role: RoleCode;
  rolePackageId?: string;
  rolePackageNameEn?: string;
  rolePackageNameAr?: string;
  permissions?: RolePermissions;
  propertyIds: string[];
  status?: MembershipStatus;
  invitedByUid?: string;
  autoSyncedDomain?: boolean;
  mfaEnrolled: boolean;
  lastMfaVerifiedAt?: string;
  ownerUid: string;
  memberUids: string[];
  updatedAt: string;
}

export type MailAuthStatus = 'UNCONFIGURED' | 'VERIFIED' | 'AUTH_ERROR';

export type MailNotificationEventType =
  | 'ROLE_ACCOUNT_CREATED'
  | 'ROLE_ACCOUNT_UPDATED'
  | 'DOMAIN_AUTO_SYNC'
  | 'PENDING_RGM_ALERT'
  | 'RGM_DECISION_ALERT'
  | 'PLAYBOOK_GUARDRAIL_ALERT'
  | 'SMTP_TEST';

export interface MailSyncConfigPublic {
  id: string;
  tenantId: string;
  officialDomain: string;
  senderEmail: string;
  senderName: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  authUsername: string;
  hasSavedCredentials: boolean;
  authStatus: MailAuthStatus;
  verifyImap?: boolean;
  lastVerifiedAt?: string;
  lastSyncAt?: string;
  lastImapMessagesCount?: number;
  lastImapUnseenCount?: number;
  lastError?: string;
  domainAutoJoinEnabled: boolean;
  defaultAutoJoinPackageId: string;
  notifyOnAccountCreated: boolean;
  notifyOnPendingRgm: boolean;
  notifyOnRgmDecision: boolean;
  notifyOnGuardrailPause: boolean;
  updatedAt: string;
  ownerUid: string;
  memberUids: string[];
}

export interface MailNotificationLog {
  id: string;
  tenantId: string;
  recipientEmails: string[];
  subject: string;
  eventType: MailNotificationEventType;
  status: 'SENT' | 'SKIPPED_UNCONFIGURED' | 'FAILED';
  providerMessageId?: string;
  errorDetail?: string;
  triggeredByUid: string;
  createdAt: string;
  ownerUid: string;
  memberUids: string[];
}

export interface FxRate {
  id: string;
  tenantId: string;
  baseCurrency: CurrencyCode;
  quoteCurrency: CurrencyCode;
  rateMicros: number;
  effectiveDate: string;
  source: string;
  ownerUid: string;
  memberUids: string[];
}

export interface Channel {
  id: string;
  tenantId: string;
  propertyId: string;
  code: string;
  nameEn: string;
  nameAr: string;
  category: ChannelCategory;
  commissionBps: number;
  paymentFeeBps: number;
  acqCostCapBps: number;
  status: ChannelStatus;
  restrictionExpiresAt?: string;
  ownerUid: string;
  memberUids: string[];
}

export interface Pipeline {
  id: string;
  tenantId: string;
  propertyId: string;
  channelId: string;
  code: string;
  nameEn: string;
  nameAr: string;
  marketSegment: string;
  currency: CurrencyCode;
  avgRoomRevMinor: number;
  avgFbRevMinor: number;
  campaignCostMinor: number;
  isSpecialRatePipeline: boolean;
  ownerUid: string;
  memberUids: string[];
}

export interface RatePlanFences {
  pipelineId: string;
  marketSegment: string;
  validFrom: string;
  validTo: string;
  allotmentCap: number;
  roomsSold: number;
  minStay: number;
  nonPublicFlag: boolean;
  cutoffReleaseDays: number;
  minFbSpendMinor?: number;
}

export interface RatePlan {
  id: string;
  tenantId: string;
  propertyId: string;
  pipelineId: string;
  code: string;
  nameEn: string;
  nameAr: string;
  currency: CurrencyCode;
  barReferenceMinor: number;
  proposedRateMinor: number;
  allowedVarianceBps: number;
  isSpecialRate: boolean;
  fences: RatePlanFences;
  status: 'ACTIVE' | 'QUARANTINED' | 'RELEASED';
  ownerUid: string;
  memberUids: string[];
}

export interface NetContributionInput {
  roomRevMinor: number;
  fbRevMinor: number;
  commissionMinor: number;
  paymentFeeMinor: number;
  campaignCostMinor: number;
  variableRoomCostMinor: number;
  displacedProfitMinor: number;
}

export interface NetContributionBreakdown extends NetContributionInput {
  grossRevenueMinor: number;
  totalDeductionsMinor: number;
  netContributionMinor: number;
}

export interface ConflictMathSnapshot {
  proposed: NetContributionBreakdown;
  competing: NetContributionBreakdown;
  profitDeltaMinor: number;
  proposedAdrMinor: number;
  barReferenceMinor: number;
  barDiscountBps: number;
  nights: number;
  rooms: number;
  checkInDate: string;
  checkOutDate: string;
  fxSnapshotDate: string;
  fxRatesUsed: Record<CurrencyCode, number>;
}

export interface ConflictCase {
  id: string;
  tenantId: string;
  propertyId: string;
  ratePlanId: string;
  proposedPipelineId: string;
  competingPipelineId: string;
  currency: CurrencyCode;
  status: 'OPEN' | 'BLOCKED_PROFIT' | 'ESCALATED_RGM' | 'APPROVED_OVERRIDE' | 'REJECTED';
  fenceViolations: string[];
  mathSnapshot: ConflictMathSnapshot;
  createdByUid: string;
  resolvedByUid?: string;
  resolutionNote?: string;
  createdAt: string;
  ownerUid: string;
  memberUids: string[];
}

export interface ChannelRestrictionRequest {
  id: string;
  tenantId: string;
  propertyId: string;
  channelId: string;
  conflictId?: string;
  action: 'PAUSE' | 'CAP' | 'BAR';
  reasonCode: string;
  reasonNote: string;
  currency: CurrencyCode;
  projectedProfitDeltaMinor: number;
  expiresAt: string;
  status: 'PENDING_RGM' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
  requestedByUid: string;
  requestedByRole: RoleCode;
  decidedByRgmUid?: string;
  decidedAt?: string;
  mfaVerifiedAt?: string;
  decisionNote?: string;
  ownerUid: string;
  memberUids: string[];
}

export interface MarketPlaybook {
  id: string;
  tenantId: string;
  playbookKey: PlaybookKey;
  nameEn: string;
  nameAr: string;
  triggerConditionEn: string;
  triggerConditionAr: string;
  guardrailEn: string;
  guardrailAr: string;
  acqCostCapBps: number;
  enabled: boolean;
  ownerUid: string;
  memberUids: string[];
}

export interface WorkflowRun {
  id: string;
  tenantId: string;
  propertyId: string;
  playbookId: string;
  playbookKey: PlaybookKey;
  idempotencyKey: string;
  state: 'QUEUED' | 'RUNNING' | 'PAUSED_GUARDRAIL' | 'ESCALATED_RGM' | 'COMPLETED' | 'FAILED';
  outboxStatus: 'PENDING' | 'DISPATCHED' | 'HELD_BY_GUARDRAIL';
  triggerPayload: Record<string, unknown>;
  startedAt: string;
  completedAt?: string;
  ownerUid: string;
  memberUids: string[];
}

export interface WorkflowStepLog {
  id: string;
  tenantId: string;
  runId: string;
  stepIndex: number;
  stepKey: string;
  status: 'SUCCEEDED' | 'BLOCKED' | 'ESCALATED';
  detailEn: string;
  detailAr: string;
  createdAt: string;
  ownerUid: string;
  memberUids: string[];
}

export interface LeadAccount {
  id: string;
  tenantId: string;
  propertyId: string;
  marketSegment: string;
  source: string;
  importBatchId?: string;
  accountName: string;
  commercialIdOrDomain: string;
  email?: string;
  phone?: string;
  requestedNights: number;
  requestedRooms: number;
  proposedRateMinor: number;
  currency: CurrencyCode;
  dedupeStatus: 'UNIQUE' | 'MERGED_DUPLICATE';
  slaDueAt?: string;
  status: string;
  createdAt: string;
  ownerUid: string;
  memberUids: string[];
}

export interface ImportBatch {
  id: string;
  tenantId: string;
  propertyId: string;
  importType: ImportType;
  idempotencyKey: string;
  fileName: string;
  totalRows: number;
  acceptedRows: number;
  quarantinedRows: number;
  createdByUid: string;
  createdAt: string;
  ownerUid: string;
  memberUids: string[];
}

export interface ImportQuarantineRow {
  id: string;
  tenantId: string;
  batchId: string;
  propertyId: string;
  importType: ImportType;
  rowNumber: number;
  reasonCode: string;
  reasonDetail: string;
  rawPayload: Record<string, unknown>;
  resolutionStatus: 'QUARANTINED' | 'REPROCESSED' | 'DISMISSED';
  ownerUid: string;
  memberUids: string[];
}

export interface AuditLog {
  id: string;
  tenantId: string;
  actorUid: string;
  actorRole: RoleCode | 'WEBHOOK' | 'SYSTEM';
  actionType: string;
  entityType: string;
  entityId: string;
  summaryEn: string;
  summaryAr: string;
  mfaVerified: boolean;
  beforeSnapshot?: Record<string, unknown>;
  afterSnapshot?: Record<string, unknown>;
  createdAt: string;
  ownerUid: string;
  memberUids: string[];
}

export interface PropertyCommandSummary {
  property: Property;
  reportingCurrency: CurrencyCode;
  fxRateMicros: number;
  fxEffectiveDate: string;
  occupancyBps: number;
  netRevparMinor: number;
  gopparMinor: number;
  channelAcqCostBps: number;
  activeConflictsCount: number;
  pendingRgmCount: number;
  unsoldAllotmentRooms: number;
  pipelineScorecards: Array<{
    pipeline: Pipeline;
    channel: Channel;
    grossRevMinor: number;
    netContributionMinor: number;
    acqCostBps: number;
    status: ChannelStatus;
  }>;
}
