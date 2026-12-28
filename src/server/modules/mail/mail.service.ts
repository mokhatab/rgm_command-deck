import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import nodemailer from 'nodemailer';
import {
  DEFAULT_OFFICIAL_DOMAIN,
  LEGACY_DEFAULT_DOMAINS,
  LEGACY_DEFAULT_MAIL_HOSTS,
  LEGACY_DEFAULT_SENDER_EMAILS,
  resolveDefaultMailSettings,
} from '../../../shared/domainDefaults';
import { isOfficialEmailForDomain } from '../../../shared/rolePackages';
import type {
  MailNotificationEventType,
  MailNotificationLog,
  MailSyncConfigPublic,
  Membership,
  RolePackage,
  Tenant,
} from '../../../shared/types';
import { decryptTenantSecret, encryptTenantSecret } from '../../core/cryptoVault';
import type { DbAdapter } from '../../core/dbTypes';
import { ApiError } from '../../core/httpUtils';
import { assertSuperAdminRgm } from '../../core/permissions';
import { appendAuditLog } from '../audit/audit.service';

export interface MailSecretDoc {
  tenantId: string;
  encryptedPassword: string;
  updatedAt: string;
  updatedByUid: string;
}

export interface SmtpAuthInput {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  authMethod?: 'PLAIN' | 'LOGIN';
}

export interface ImapAuthInput {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}

export interface MailTransportDeps {
  verifySmtp?: (cfg: SmtpAuthInput) => Promise<void>;
  sendSmtp?: (
    cfg: SmtpAuthInput,
    msg: { from: string; to: string[]; subject: string; text: string; html: string }
  ) => Promise<{ messageId: string }>;
  verifyAndCheckImap?: (cfg: ImapAuthInput) => Promise<{ totalMessages: number; unseenMessages: number }>;
}

function buildNodemailerTransport(cfg: SmtpAuthInput, methodOverride?: 'PLAIN' | 'LOGIN') {
  const effectiveSecure = cfg.port === 587 ? false : cfg.port === 465 ? true : cfg.secure;
  const authMethod = methodOverride || cfg.authMethod;
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: effectiveSecure,
    ...(cfg.port === 587 && !effectiveSecure ? { requireTLS: true } : {}),
    ...(authMethod ? { authMethod } : {}),
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 12_000,
  });
}

async function defaultVerifySmtp(cfg: SmtpAuthInput): Promise<void> {
  const first = buildNodemailerTransport(cfg, cfg.authMethod || 'PLAIN');
  try {
    await first.verify();
    return;
  } catch (err) {
    const code = (err as { responseCode?: number })?.responseCode;
    const msg = err instanceof Error ? err.message : '';
    // Some Exim/cPanel servers reject AUTH PLAIN yet accept AUTH LOGIN
    if (code === 535 || msg.includes('535') || msg.includes('EAUTH')) {
      const retryLogin = buildNodemailerTransport(cfg, 'LOGIN');
      try {
        await retryLogin.verify();
        return;
      } finally {
        retryLogin.close();
      }
    }
    throw err;
  } finally {
    first.close();
  }
}

async function defaultSendSmtp(
  cfg: SmtpAuthInput,
  msg: { from: string; to: string[]; subject: string; text: string; html: string }
): Promise<{ messageId: string }> {
  const sendWith = async (method: 'PLAIN' | 'LOGIN') => {
    const transporter = buildNodemailerTransport(cfg, method);
    try {
      const info = await transporter.sendMail({
        from: msg.from,
        to: msg.to.join(', '),
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      });
      return { messageId: info.messageId || `msg_${Date.now()}` };
    } finally {
      transporter.close();
    }
  };

  try {
    return await sendWith(cfg.authMethod || 'PLAIN');
  } catch (err) {
    const code = (err as { responseCode?: number })?.responseCode;
    if (code === 535 && cfg.authMethod !== 'LOGIN') {
      return sendWith('LOGIN');
    }
    throw err;
  }
}

async function defaultVerifyAndCheckImap(
  cfg: ImapAuthInput
): Promise<{ totalMessages: number; unseenMessages: number }> {
  return new Promise((resolve, reject) => {
    const effectiveSecure = cfg.port === 143 ? false : cfg.port === 993 ? true : cfg.secure;
    const socket = effectiveSecure
      ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host, timeout: 10_000 })
      : net.connect({ host: cfg.host, port: cfg.port, timeout: 10_000 });

    let stage: 'GREETING' | 'AUTH_CHALLENGE' | 'LOGIN' | 'STATUS' | 'LOGOUT' | 'DONE' = 'GREETING';
    let buffer = '';
    let totalMessages = 0;
    let unseenMessages = 0;
    let settled = false;
    const plainToken = Buffer.from(`\0${cfg.user}\0${cfg.pass}`, 'utf8').toString('base64');

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // ignore close errors
      }
      if (err) reject(err);
      else resolve({ totalMessages, unseenMessages });
    };

    socket.on('timeout', () => finish(new Error('IMAP verification timed out')));
    socket.on('error', (err) => finish(err));

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\r\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (!line) continue;
        if (stage === 'GREETING' && (line.startsWith('* OK') || line.startsWith('* PREAUTH'))) {
          stage = 'AUTH_CHALLENGE';
          socket.write('a1 AUTHENTICATE PLAIN\r\n');
          continue;
        }
        if (stage === 'AUTH_CHALLENGE') {
          if (line.startsWith('+')) {
            stage = 'LOGIN';
            socket.write(`${plainToken}\r\n`);
            continue;
          }
          if (line.startsWith('a1 NO') || line.startsWith('a1 BAD')) {
            finish(new Error(`IMAP authentication failed: ${line}`));
            return;
          }
        }
        if (stage === 'LOGIN') {
          if (line.startsWith('a1 OK')) {
            stage = 'STATUS';
            socket.write('a2 STATUS "INBOX" (MESSAGES UNSEEN)\r\n');
          } else if (line.startsWith('a1 NO') || line.startsWith('a1 BAD')) {
            finish(new Error('IMAP authentication rejected credentials ([AUTHENTICATIONFAILED])'));
            return;
          }
          continue;
        }
        if (stage === 'STATUS') {
          const msgMatch = line.match(/MESSAGES\s+(\d+)/i);
          const unseenMatch = line.match(/UNSEEN\s+(\d+)/i);
          if (msgMatch) totalMessages = Number(msgMatch[1]);
          if (unseenMatch) unseenMessages = Number(unseenMatch[1]);
          if (line.startsWith('a2 OK')) {
            stage = 'LOGOUT';
            socket.write('a3 LOGOUT\r\n');
          } else if (line.startsWith('a2 NO') || line.startsWith('a2 BAD')) {
            finish(new Error('IMAP INBOX status query failed'));
            return;
          }
          continue;
        }
        if (stage === 'LOGOUT' && (line.startsWith('a3 OK') || line.startsWith('* BYE'))) {
          stage = 'DONE';
          finish();
          return;
        }
      }
    });
  });
}

export function buildDefaultMailSyncConfig(tenant: Tenant, now = new Date().toISOString()): MailSyncConfigPublic {
  const settings = resolveDefaultMailSettings(tenant.officialDomain);
  return {
    id: tenant.id,
    tenantId: tenant.id,
    officialDomain: settings.officialDomain,
    senderEmail: settings.senderEmail,
    senderName: tenant.nameEn || 'RGM Command Deck',
    smtpHost: settings.smtpHost,
    smtpPort: settings.smtpPort,
    smtpSecure: settings.smtpSecure,
    imapHost: settings.imapHost,
    imapPort: settings.imapPort,
    imapSecure: settings.imapSecure,
    authUsername: settings.authUsername,
    hasSavedCredentials: false,
    authStatus: 'UNCONFIGURED',
    verifyImap: true,
    domainAutoJoinEnabled: false,
    defaultAutoJoinPackageId: `${tenant.id}_pkg_sales_manager`,
    notifyOnAccountCreated: true,
    notifyOnPendingRgm: true,
    notifyOnRgmDecision: true,
    notifyOnGuardrailPause: true,
    updatedAt: now,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  };
}

export async function getOrInitMailSyncConfig(
  db: DbAdapter,
  tenant: Tenant
): Promise<MailSyncConfigPublic> {
  const cfgDoc = await db.collection<MailSyncConfigPublic>('mail_sync_configs').doc(tenant.id).get();
  if (cfgDoc.exists && cfgDoc.data()) {
    const cfg = cfgDoc.data()!;
    if (
      cfg.authStatus !== 'VERIFIED' &&
      LEGACY_DEFAULT_DOMAINS.has(cfg.officialDomain) &&
      (LEGACY_DEFAULT_MAIL_HOSTS.has(cfg.smtpHost) || LEGACY_DEFAULT_SENDER_EMAILS.has(cfg.senderEmail))
    ) {
      const upgradedSettings = resolveDefaultMailSettings(DEFAULT_OFFICIAL_DOMAIN);
      const upgraded: MailSyncConfigPublic = {
        ...cfg,
        ...upgradedSettings,
        authStatus: 'UNCONFIGURED',
        lastError: '',
        hasSavedCredentials: false,
        verifyImap: cfg.verifyImap ?? true,
        updatedAt: new Date().toISOString(),
      };
      await db.collection<MailSyncConfigPublic>('mail_sync_configs').doc(tenant.id).set(upgraded);
      return upgraded;
    }
    const secretDoc = await db.collection<MailSecretDoc>('mail_configs').doc(tenant.id).get();
    const envAvailable = Boolean(
      process.env.MAIL_PASSWORD && cfg.officialDomain === DEFAULT_OFFICIAL_DOMAIN
    );
    return {
      ...cfg,
      verifyImap: cfg.verifyImap ?? true,
      hasSavedCredentials: Boolean((secretDoc.exists && secretDoc.data()?.encryptedPassword) || envAvailable),
    };
  }
  const initial = buildDefaultMailSyncConfig(tenant);
  const envAvailable = Boolean(process.env.MAIL_PASSWORD);
  initial.hasSavedCredentials = envAvailable;
  await db.collection<MailSyncConfigPublic>('mail_sync_configs').doc(tenant.id).set(initial);
  return initial;
}

async function resolveMailPassword(
  db: DbAdapter,
  tenantId: string,
  officialDomain: string,
  suppliedPassword?: string,
  useEnvSecret?: boolean
): Promise<string | null> {
  if (suppliedPassword !== undefined && suppliedPassword.length > 0) {
    return suppliedPassword;
  }
  if (useEnvSecret && process.env.MAIL_PASSWORD && officialDomain.toLowerCase() === DEFAULT_OFFICIAL_DOMAIN) {
    return process.env.MAIL_PASSWORD;
  }
  const [secretDoc, whSecretDoc] = await Promise.all([
    db.collection<MailSecretDoc>('mail_configs').doc(tenantId).get(),
    db.collection<{ secretHex: string }>('webhook_secrets').doc(tenantId).get(),
  ]);
  if (secretDoc.exists && secretDoc.data()?.encryptedPassword && whSecretDoc.exists && whSecretDoc.data()?.secretHex) {
    try {
      return decryptTenantSecret(whSecretDoc.data()!.secretHex, tenantId, secretDoc.data()!.encryptedPassword);
    } catch {
      return null;
    }
  }
  if (process.env.MAIL_PASSWORD && officialDomain.toLowerCase() === DEFAULT_OFFICIAL_DOMAIN) {
    return process.env.MAIL_PASSWORD;
  }
  return null;
}

export async function authenticateAndSaveMailConfig(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  actorUid: string,
  input: {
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
    password?: string;
    useEnvSecret?: boolean;
    domainAutoJoinEnabled: boolean;
    defaultAutoJoinPackageId: string;
    notifyOnAccountCreated: boolean;
    notifyOnPendingRgm: boolean;
    notifyOnRgmDecision: boolean;
    notifyOnGuardrailPause: boolean;
    verifyConnection: boolean;
    verifyImap?: boolean;
  },
  deps: MailTransportDeps = {}
): Promise<{ config: MailSyncConfigPublic; verification: { smtpOk: boolean; imapOk: boolean; totalMessages?: number; unseenMessages?: number } }> {
  assertSuperAdminRgm(membership);

  const normalizedDomain = input.officialDomain.trim().toLowerCase();
  const normalizedSender = input.senderEmail.trim().toLowerCase();
  if (!isOfficialEmailForDomain(normalizedSender, normalizedDomain)) {
    throw new ApiError(
      400,
      'INVALID_OFFICIAL_SENDER_DOMAIN',
      `Sender email (${normalizedSender}) must belong to official domain @${normalizedDomain}.`
    );
  }

  const pkgDoc = await db.collection<RolePackage>('role_packages').doc(input.defaultAutoJoinPackageId).get();
  if (!pkgDoc.exists || pkgDoc.data()?.tenantId !== tenant.id) {
    throw new ApiError(404, 'ROLE_PACKAGE_NOT_FOUND', 'Selected default auto-join role package not found.');
  }

  const currentCfg = await getOrInitMailSyncConfig(db, tenant);
  const resolvedPassword = await resolveMailPassword(
    db,
    tenant.id,
    normalizedDomain,
    input.password,
    input.useEnvSecret
  );

  const now = new Date().toISOString();
  let smtpOk = false;
  let imapOk = false;
  let totalMessages: number | undefined = currentCfg.lastImapMessagesCount;
  let unseenMessages: number | undefined = currentCfg.lastImapUnseenCount;
  let nextAuthStatus = currentCfg.authStatus;
  let lastError: string | undefined;

  const hasInlinePassword = Boolean(input.password && input.password.length > 0);
  const shouldVerifyImap = input.verifyImap !== false;
  const normalizedSmtpSecure = input.smtpPort === 465 ? true : input.smtpPort === 587 ? false : input.smtpSecure;

  if (input.verifyConnection || hasInlinePassword) {
    if (!resolvedPassword) {
      throw new ApiError(
        400,
        'MAIL_PASSWORD_REQUIRED',
        'Enter the official SMTP/IMAP mailbox password to verify authentication.'
      );
    }
    try {
      const verifySmtpFn = deps.verifySmtp || defaultVerifySmtp;
      await verifySmtpFn({
        host: input.smtpHost.trim(),
        port: input.smtpPort,
        secure: normalizedSmtpSecure,
        user: input.authUsername.trim(),
        pass: resolvedPassword,
      });
      smtpOk = true;

      if (shouldVerifyImap) {
        const verifyImapFn = deps.verifyAndCheckImap || defaultVerifyAndCheckImap;
        const imapStats = await verifyImapFn({
          host: input.imapHost.trim(),
          port: input.imapPort,
          secure: input.imapSecure,
          user: input.authUsername.trim(),
          pass: resolvedPassword,
        });
        imapOk = true;
        totalMessages = imapStats.totalMessages;
        unseenMessages = imapStats.unseenMessages;
      }
      nextAuthStatus = 'VERIFIED';
      lastError = undefined;
    } catch (err) {
      nextAuthStatus = 'AUTH_ERROR';
      const rawMessage = err instanceof Error ? err.message : 'Mail server authentication failed';
      const isAuthReject = /535|incorrect authentication|authentication failed|invalid login|eauth/i.test(rawMessage);
      lastError = isAuthReject
        ? `${rawMessage} — Verify in cPanel that ${input.authUsername.trim()} is an active Email Account (not an alias/forwarder), confirm its mailbox password, check cPHulk brute-force locks, or test Port 587 STARTTLS / SMTP-only verification.`
        : rawMessage;
      await db
        .collection<MailSyncConfigPublic>('mail_sync_configs')
        .doc(tenant.id)
        .update({
          officialDomain: input.officialDomain.trim().toLowerCase().replace(/^@/, ''),
          senderEmail: input.senderEmail.trim().toLowerCase(),
          senderName: input.senderName.trim(),
          smtpHost: input.smtpHost.trim(),
          smtpPort: input.smtpPort,
          smtpSecure: normalizedSmtpSecure,
          imapHost: input.imapHost.trim(),
          imapPort: input.imapPort,
          imapSecure: input.imapSecure,
          authUsername: input.authUsername.trim(),
          verifyImap: shouldVerifyImap,
          domainAutoJoinEnabled: input.domainAutoJoinEnabled,
          defaultAutoJoinPackageId: input.defaultAutoJoinPackageId,
          notifyOnAccountCreated: input.notifyOnAccountCreated,
          notifyOnPendingRgm: input.notifyOnPendingRgm,
          notifyOnRgmDecision: input.notifyOnRgmDecision,
          notifyOnGuardrailPause: input.notifyOnGuardrailPause,
          authStatus: 'AUTH_ERROR',
          lastError,
          updatedAt: new Date().toISOString(),
        })
        .catch(() => undefined);
      throw new ApiError(400, 'MAIL_AUTH_FAILED', lastError);
    }
  }

  if (resolvedPassword && (hasInlinePassword || (input.verifyConnection && input.useEnvSecret))) {
    const whSecretDoc = await db.collection<{ secretHex: string }>('webhook_secrets').doc(tenant.id).get();
    if (!whSecretDoc.exists || !whSecretDoc.data()?.secretHex) {
      throw new ApiError(500, 'TENANT_KEY_MISSING');
    }
    const encryptedPassword = encryptTenantSecret(whSecretDoc.data()!.secretHex, tenant.id, resolvedPassword);
    await db.collection<MailSecretDoc>('mail_configs').doc(tenant.id).set({
      tenantId: tenant.id,
      encryptedPassword,
      updatedAt: now,
      updatedByUid: actorUid,
    });
  }

  const resolvedLastVerifiedAt = smtpOk && imapOk ? now : currentCfg.lastVerifiedAt;
  const resolvedLastSyncAt = imapOk ? now : currentCfg.lastSyncAt;
  const nextCfg: MailSyncConfigPublic = {
    id: tenant.id,
    tenantId: tenant.id,
    officialDomain: normalizedDomain,
    senderEmail: normalizedSender,
    senderName: input.senderName.trim(),
    smtpHost: input.smtpHost.trim(),
    smtpPort: input.smtpPort,
    smtpSecure: input.smtpSecure,
    imapHost: input.imapHost.trim(),
    imapPort: input.imapPort,
    imapSecure: input.imapSecure,
    authUsername: input.authUsername.trim(),
    hasSavedCredentials: Boolean(resolvedPassword || currentCfg.hasSavedCredentials),
    verifyImap: shouldVerifyImap,
    authStatus: nextAuthStatus,
    ...(lastError ? { lastError } : nextAuthStatus === 'VERIFIED' ? { lastError: '' } : {}),
    ...(resolvedLastVerifiedAt !== undefined ? { lastVerifiedAt: resolvedLastVerifiedAt } : {}),
    ...(resolvedLastSyncAt !== undefined ? { lastSyncAt: resolvedLastSyncAt } : {}),
    ...(totalMessages !== undefined ? { lastImapMessagesCount: totalMessages } : {}),
    ...(unseenMessages !== undefined ? { lastImapUnseenCount: unseenMessages } : {}),
    ...(lastError !== undefined ? { lastError } : {}),
    domainAutoJoinEnabled: input.domainAutoJoinEnabled,
    defaultAutoJoinPackageId: input.defaultAutoJoinPackageId,
    notifyOnAccountCreated: input.notifyOnAccountCreated,
    notifyOnPendingRgm: input.notifyOnPendingRgm,
    notifyOnRgmDecision: input.notifyOnRgmDecision,
    notifyOnGuardrailPause: input.notifyOnGuardrailPause,
    updatedAt: now,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  };

  await db.collection<MailSyncConfigPublic>('mail_sync_configs').doc(tenant.id).set(nextCfg);
  await db.collection<Tenant>('tenants').doc(tenant.id).update({
    officialDomain: normalizedDomain,
  });

  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid,
    actorRole: 'REGIONAL_GM',
    actionType: smtpOk && imapOk ? 'OFFICIAL_MAIL_AUTHENTICATED' : 'OFFICIAL_MAIL_POLICY_UPDATED',
    entityType: 'mail_sync_config',
    entityId: tenant.id,
    summaryEn:
      smtpOk && imapOk
        ? `Authenticated official SMTP/IMAP mail (${normalizedSender}) for @${normalizedDomain}; inbox synced (${totalMessages ?? 0} messages).`
        : `Updated official domain auto-sync policy for @${normalizedDomain} (auto-join=${input.domainAutoJoinEnabled}).`,
    summaryAr:
      smtpOk && imapOk
        ? `تم توثيق خادم البريد الرسمي (${normalizedSender}) لنطاق @${normalizedDomain} ومزامنة الصندوق.`
        : `تم تحديث سياسة مزامنة النطاق الرسمي @${normalizedDomain}.`,
    mfaVerified: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  });

  return {
    config: nextCfg,
    verification: { smtpOk, imapOk, totalMessages, unseenMessages },
  };
}

export async function dispatchGovernanceNotification(
  db: DbAdapter,
  tenant: Tenant,
  params: {
    eventType: MailNotificationEventType;
    recipientEmails: string[];
    subject: string;
    textBody: string;
    htmlBody: string;
    triggeredByUid: string;
  },
  deps: MailTransportDeps = {}
): Promise<MailNotificationLog> {
  const cfg = await getOrInitMailSyncConfig(db, tenant);
  const now = new Date().toISOString();
  const logId = `mail_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const cleanRecipients = Array.from(
    new Set(params.recipientEmails.map((e) => e.trim().toLowerCase()).filter(Boolean))
  );

  const buildLog = (
    status: MailNotificationLog['status'],
    extra: { providerMessageId?: string; errorDetail?: string } = {}
  ): MailNotificationLog => ({
    id: logId,
    tenantId: tenant.id,
    recipientEmails: cleanRecipients,
    subject: params.subject,
    eventType: params.eventType,
    status,
    ...(extra.providerMessageId !== undefined ? { providerMessageId: extra.providerMessageId } : {}),
    ...(extra.errorDetail !== undefined ? { errorDetail: extra.errorDetail } : {}),
    triggeredByUid: params.triggeredByUid,
    createdAt: now,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  });

  if (cleanRecipients.length === 0) {
    const log = buildLog('SKIPPED_UNCONFIGURED', { errorDetail: 'No target recipient email addresses.' });
    await db.collection<MailNotificationLog>('mail_notifications').doc(logId).set(log);
    return log;
  }

  const password = await resolveMailPassword(db, tenant.id, cfg.officialDomain);
  if (!password || cfg.authStatus === 'UNCONFIGURED') {
    const log = buildLog('SKIPPED_UNCONFIGURED', {
      errorDetail: 'Official SMTP credentials have not been verified in RGM Mail Auth yet.',
    });
    await db.collection<MailNotificationLog>('mail_notifications').doc(logId).set(log);
    return log;
  }

  try {
    const sendFn = deps.sendSmtp || defaultSendSmtp;
    const sent = await sendFn(
      {
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpSecure,
        user: cfg.authUsername,
        pass: password,
      },
      {
        from: `"${cfg.senderName}" <${cfg.senderEmail}>`,
        to: cleanRecipients,
        subject: params.subject,
        text: params.textBody,
        html: params.htmlBody,
      }
    );
    const log = buildLog('SENT', { providerMessageId: sent.messageId });
    await db.collection<MailNotificationLog>('mail_notifications').doc(logId).set(log);
    return log;
  } catch (err) {
    const log = buildLog('FAILED', {
      errorDetail: err instanceof Error ? err.message : 'SMTP delivery failed',
    });
    await db.collection<MailNotificationLog>('mail_notifications').doc(logId).set(log);
    return log;
  }
}

export async function getSuperAdminRecipients(db: DbAdapter, tenant: Tenant, mailCfg?: MailSyncConfigPublic): Promise<string[]> {
  const memSnap = await db.collection<Membership>('memberships').where('tenantId', '==', tenant.id).limit(50).get();
  const emails = memSnap.docs
    .map((d) => d.data()!)
    .filter((m) => m.role === 'REGIONAL_GM' && m.status !== 'SUSPENDED' && m.email)
    .map((m) => m.email!.toLowerCase());
  if (mailCfg?.senderEmail) emails.push(mailCfg.senderEmail.toLowerCase());
  return Array.from(new Set(emails));
}

export async function syncOfficialDomainAndInbox(
  db: DbAdapter,
  tenant: Tenant,
  membership: Membership,
  actorUid: string,
  options: { testRecipientEmail?: string },
  deps: MailTransportDeps = {}
) {
  assertSuperAdminRgm(membership);
  const cfg = await getOrInitMailSyncConfig(db, tenant);
  const now = new Date().toISOString();

  const memSnap = await db.collection<Membership>('memberships').where('tenantId', '==', tenant.id).limit(50).get();
  let matchedOfficialCount = 0;
  for (const doc of memSnap.docs) {
    const mem = doc.data()!;
    if (isOfficialEmailForDomain(mem.email, cfg.officialDomain)) {
      matchedOfficialCount += 1;
      if (!mem.autoSyncedDomain) {
        await db.collection<Membership>('memberships').doc(mem.id).update({
          autoSyncedDomain: true,
          updatedAt: now,
        });
      }
    }
  }

  let imapStats: { totalMessages: number; unseenMessages: number } | null = null;
  const password = await resolveMailPassword(db, tenant.id, cfg.officialDomain);
  if (password && cfg.authStatus === 'VERIFIED' && cfg.verifyImap !== false) {
    const checkImap = deps.verifyAndCheckImap || defaultVerifyAndCheckImap;
    imapStats = await checkImap({
      host: cfg.imapHost,
      port: cfg.imapPort,
      secure: cfg.imapSecure,
      user: cfg.authUsername,
      pass: password,
    });
    await db.collection<MailSyncConfigPublic>('mail_sync_configs').doc(tenant.id).update({
      lastSyncAt: now,
      lastImapMessagesCount: imapStats.totalMessages,
      lastImapUnseenCount: imapStats.unseenMessages,
      updatedAt: now,
    });
  } else {
    await db.collection<MailSyncConfigPublic>('mail_sync_configs').doc(tenant.id).update({
      lastSyncAt: now,
      updatedAt: now,
    });
  }

  let testMailLog: MailNotificationLog | null = null;
  if (options.testRecipientEmail && options.testRecipientEmail.trim().length > 3) {
    testMailLog = await dispatchGovernanceNotification(
      db,
      tenant,
      {
        eventType: 'SMTP_TEST',
        recipientEmails: [options.testRecipientEmail.trim()],
        subject: `[${tenant.nameEn}] Official Domain Notification Sync Verified (@${cfg.officialDomain})`,
        textBody: `Authenticated official notification dispatch from ${cfg.senderEmail} for ${tenant.nameEn}.\nMatched official domain accounts: ${matchedOfficialCount}.`,
        htmlBody: `<p>Authenticated official notification dispatch from <strong>${cfg.senderEmail}</strong> for <strong>${tenant.nameEn}</strong>.</p><p>Official domain: <code>@${cfg.officialDomain}</code> &bull; Matched accounts: <strong>${matchedOfficialCount}</strong>.</p>`,
        triggeredByUid: actorUid,
      },
      deps
    );
  }

  await appendAuditLog(db, {
    tenantId: tenant.id,
    actorUid,
    actorRole: 'REGIONAL_GM',
    actionType: 'OFFICIAL_DOMAIN_SYNC_RUN',
    entityType: 'mail_sync_config',
    entityId: tenant.id,
    summaryEn: `Synced @${cfg.officialDomain}: ${matchedOfficialCount} official accounts${imapStats ? `, IMAPS INBOX=${imapStats.totalMessages} (${imapStats.unseenMessages} unseen)` : ''}.`,
    summaryAr: `مزامنة النطاق الرسمي @${cfg.officialDomain}: ${matchedOfficialCount} حساب رسمي.`,
    mfaVerified: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  });

  const refreshed = await getOrInitMailSyncConfig(db, tenant);
  return {
    config: refreshed,
    matchedOfficialCount,
    imapStats,
    testMailLog,
  };
}
