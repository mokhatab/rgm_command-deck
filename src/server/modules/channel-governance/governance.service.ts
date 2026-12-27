import crypto from 'node:crypto';
import { parseMajorStringToMinor } from '../../../shared/money';
import type {
  Channel,
  ChannelRestrictionRequest,
  CurrencyCode,
  Membership,
  Tenant,
} from '../../../shared/types';
import type { VerifiedIdentity } from '../../core/authMiddleware';
import type { DbAdapter } from '../../core/dbTypes';
import { ApiError } from '../../core/httpUtils';
import { assertPackagePermission, assertPropertyAccess } from '../../core/permissions';
import { buildOtpAuthUri, generateBase32Secret, verifyTotpCode } from '../../core/totp';
import { appendAuditLog } from '../audit/audit.service';
import {
  dispatchGovernanceNotification,
  getOrInitMailSyncConfig,
  getSuperAdminRecipients,
  type MailTransportDeps,
} from '../mail/mail.service';

interface MfaEnrollmentDoc {
  uid: string;
  secretBase32: string;
  verified: boolean;
  lastVerifiedAt?: string;
}

export async function enrollTotpMfa(db: DbAdapter, identity: VerifiedIdentity) {
  const secretBase32 = generateBase32Secret(20);
  await db.collection<MfaEnrollmentDoc>('mfa_enrollments').doc(identity.uid).set({
    uid: identity.uid,
    secretBase32,
    verified: false,
  });
  return {
    secretBase32,
    otpauthUri: buildOtpAuthUri(identity.email || identity.uid, secretBase32),
  };
}

export async function verifyTotpMfaEnrollment(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  uid: string,
  code: string
) {
  const doc = await db.collection<MfaEnrollmentDoc>('mfa_enrollments').doc(uid).get();
  if (!doc.exists || !doc.data()) {
    throw new ApiError(400, 'MFA_NOT_ENROLLED');
  }
  if (!verifyTotpCode(doc.data()!.secretBase32, code)) {
    throw new ApiError(403, 'MFA_CODE_INVALID', 'Invalid TOTP verification code');
  }
  const now = new Date().toISOString();
  await db.collection<MfaEnrollmentDoc>('mfa_enrollments').doc(uid).update({
    verified: true,
    lastVerifiedAt: now,
  });
  await db.collection<Membership>('memberships').doc(membership.id).update({
    mfaEnrolled: true,
    lastMfaVerifiedAt: now,
    updatedAt: now,
  });
  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid: uid,
    actorRole: membership.role,
    actionType: 'MFA_ENROLLED_VERIFIED',
    entityType: 'membership',
    entityId: membership.id,
    summaryEn: 'Verified TOTP Authenticator MFA enrollment for RGM Governance Gate.',
    summaryAr: 'تم توثيق تطبيق المصادقة الثنائية TOTP لبوابة المدير الإقليمي.',
    mfaVerified: true,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  });
  return { mfaEnrolled: true, verifiedAt: now };
}

export async function submitChannelRestriction(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  actorUid: string,
  input: {
    propertyId: string;
    channelId: string;
    conflictId?: string;
    action: 'PAUSE' | 'CAP' | 'BAR';
    reasonCode: string;
    reasonNote: string;
    currency: CurrencyCode;
    projectedProfitDeltaMajor: string;
    expiresAt: string;
  },
  mailTransport?: MailTransportDeps
) {
  assertPackagePermission(membership, 'canSubmitRestrictions');
  assertPropertyAccess(membership, input.propertyId);

  const chDoc = await db.collection<Channel>('channels').doc(input.channelId).get();
  if (!chDoc.exists || chDoc.data()?.tenantId !== tenant.id) {
    throw new ApiError(404, 'CHANNEL_NOT_FOUND');
  }

  const reqId = `req_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const record: ChannelRestrictionRequest = {
    id: reqId,
    tenantId: tenant.id,
    propertyId: input.propertyId,
    channelId: input.channelId,
    conflictId: input.conflictId,
    action: input.action,
    reasonCode: input.reasonCode,
    reasonNote: input.reasonNote,
    currency: input.currency,
    projectedProfitDeltaMinor: parseMajorStringToMinor(input.projectedProfitDeltaMajor),
    expiresAt: input.expiresAt,
    status: 'PENDING_RGM',
    requestedByUid: actorUid,
    requestedByRole: membership.role,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  };
  await db.collection<ChannelRestrictionRequest>('channel_restriction_requests').doc(reqId).set(record);

  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid,
    actorRole: membership.role,
    actionType: 'CHANNEL_RESTRICTION_REQUESTED',
    entityType: 'channel_restriction_request',
    entityId: reqId,
    summaryEn: `${membership.role} submitted PENDING_RGM ${input.action} request for channel ${chDoc.data()!.code} (${input.reasonCode}).`,
    summaryAr: `تقدّم ${membership.role} بطلب ${input.action} للقناة ${chDoc.data()!.code} بانتظار موافقة المدير الإقليمي.`,
    mfaVerified: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
    afterSnapshot: { status: 'PENDING_RGM', action: input.action, expiresAt: input.expiresAt },
  });

  const mailCfg = await getOrInitMailSyncConfig(db, tenant);
  if (mailCfg.notifyOnPendingRgm) {
    const recipients = await getSuperAdminRecipients(db, tenant, mailCfg);
    await dispatchGovernanceNotification(
      db,
      tenant,
      {
        eventType: 'PENDING_RGM_ALERT',
        recipientEmails: recipients,
        subject: `[${tenant.nameEn}] PENDING_RGM Approval Needed: ${input.action} ${chDoc.data()!.code}`,
        textBody: `${membership.displayName} (${membership.role}) submitted a ${input.action} channel restriction on ${chDoc.data()!.code} (${input.reasonCode}). Note: ${input.reasonNote}`,
        htmlBody: `<p><strong>${membership.displayName}</strong> (<code>${membership.role}</code>) submitted a <strong>PENDING_RGM</strong> channel restriction.</p><ul><li>Action: <strong>${input.action}</strong> on <strong>${chDoc.data()!.code}</strong></li><li>Reason: <code>${input.reasonCode}</code> — ${input.reasonNote}</li></ul><p>Requires <strong>REGIONAL_GM + TOTP MFA</strong> sign-off.</p>`,
        triggeredByUid: actorUid,
      },
      mailTransport
    );
  }

  return { request: record };
}

export async function decideChannelRestriction(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  actorUid: string,
  restrictionId: string,
  input: { decision: 'APPROVED' | 'REJECTED'; decisionNote: string; expiresAt?: string; totpCode: string },
  mailTransport?: MailTransportDeps
) {
  if (membership.role !== 'REGIONAL_GM') {
    await appendAuditLog(db, {
      tenantId: tenant.id,
      actorUid,
      actorRole: membership.role,
      actionType: 'UNAUTHORIZED_RGM_DECISION_ATTEMPT',
      entityType: 'channel_restriction_request',
      entityId: restrictionId,
      summaryEn: `Blocked ${membership.role} from deciding channel restriction ${restrictionId} (403 Forbidden).`,
      summaryAr: `تم منع ${membership.role} من البت في تقييد القناة ${restrictionId} (صلاحية REGIONAL_GM فقط).`,
      mfaVerified: false,
      ownerUid: tenant.ownerUid,
      memberUids: tenant.memberUids,
    });
    throw new ApiError(
      403,
      'ROLE_FORBIDDEN_RGM_ONLY',
      `Role ${membership.role} cannot approve or reject channel restrictions. REGIONAL_GM with MFA required.`
    );
  }

  const mfaDoc = await db.collection<MfaEnrollmentDoc>('mfa_enrollments').doc(actorUid).get();
  if (!mfaDoc.exists || !mfaDoc.data()?.verified) {
    throw new ApiError(
      403,
      'MFA_ENROLLMENT_REQUIRED',
      'REGIONAL_GM must enroll and verify TOTP MFA before deciding channel restrictions.'
    );
  }
  if (!verifyTotpCode(mfaDoc.data()!.secretBase32, input.totpCode)) {
    throw new ApiError(403, 'MFA_CODE_INVALID', 'Invalid 6-digit TOTP MFA verification code.');
  }

  const reqDoc = await db
    .collection<ChannelRestrictionRequest>('channel_restriction_requests')
    .doc(restrictionId)
    .get();
  if (!reqDoc.exists || reqDoc.data()?.tenantId !== tenant.id) {
    throw new ApiError(404, 'RESTRICTION_REQUEST_NOT_FOUND');
  }
  const restriction = reqDoc.data()!;
  if (restriction.status !== 'PENDING_RGM') {
    throw new ApiError(409, 'ALREADY_DECIDED', `Request already ${restriction.status}`);
  }

  const now = new Date().toISOString();
  const nextExpiresAt = input.expiresAt || restriction.expiresAt;
  await db.collection<ChannelRestrictionRequest>('channel_restriction_requests').doc(restriction.id).update({
    status: input.decision,
    decidedByRgmUid: actorUid,
    decidedAt: now,
    mfaVerifiedAt: now,
    decisionNote: input.decisionNote,
    expiresAt: nextExpiresAt,
  });

  const nextChannelStatus =
    input.decision === 'APPROVED'
      ? restriction.action === 'BAR'
        ? 'BARRED'
        : 'RESTRICTED'
      : 'OPEN';

  await db.collection<Channel>('channels').doc(restriction.channelId).update({
    status: nextChannelStatus,
    restrictionExpiresAt: input.decision === 'APPROVED' ? nextExpiresAt : '',
  });

  await db.collection<MfaEnrollmentDoc>('mfa_enrollments').doc(actorUid).update({
    lastVerifiedAt: now,
  });

  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid,
    actorRole: 'REGIONAL_GM',
    actionType: `CHANNEL_RESTRICTION_${input.decision}`,
    entityType: 'channel_restriction_request',
    entityId: restriction.id,
    summaryEn: `REGIONAL_GM MFA ${input.decision} ${restriction.action} on channel ${restriction.channelId}: ${input.decisionNote}`,
    summaryAr: `قرار المدير الإقليمي (MFA) ${input.decision} لطلب ${restriction.action} على القناة ${restriction.channelId}.`,
    mfaVerified: true,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
    beforeSnapshot: { status: 'PENDING_RGM' },
    afterSnapshot: {
      status: input.decision,
      channelStatus: nextChannelStatus,
      expiresAt: nextExpiresAt,
    },
  });

  const mailCfg = await getOrInitMailSyncConfig(db, tenant);
  if (mailCfg.notifyOnRgmDecision) {
    const requesterDoc = await db
      .collection<Membership>('memberships')
      .doc(`${tenant.id}_${restriction.requestedByUid}`)
      .get();
    const rgmEmails = await getSuperAdminRecipients(db, tenant, mailCfg);
    const reqEmail = requesterDoc.data()?.email;
    const recipients = reqEmail ? [...rgmEmails, reqEmail] : rgmEmails;
    await dispatchGovernanceNotification(
      db,
      tenant,
      {
        eventType: 'RGM_DECISION_ALERT',
        recipientEmails: recipients,
        subject: `[${tenant.nameEn}] RGM Gate ${input.decision}: ${restriction.action} (${nextChannelStatus})`,
        textBody: `REGIONAL_GM verified TOTP MFA and ${input.decision} restriction ${restriction.id} (${input.decisionNote}). Channel status: ${nextChannelStatus}.`,
        htmlBody: `<p><strong>REGIONAL_GM</strong> verified TOTP MFA and marked restriction <code>${restriction.id}</code> as <strong>${input.decision}</strong>.</p><p>Channel Status: <strong>${nextChannelStatus}</strong> &bull; Note: ${input.decisionNote}</p>`,
        triggeredByUid: actorUid,
      },
      mailTransport
    );
  }

  return {
    requestId: restriction.id,
    status: input.decision,
    channelStatus: nextChannelStatus,
    mfaVerified: true,
    decidedAt: now,
  };
}
