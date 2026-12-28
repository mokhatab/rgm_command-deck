import http from 'node:http';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app';
import type { MailTransportDeps } from '../src/server/modules/mail/mail.service';
import type { VerifyIdTokenFn } from '../src/server/core/authMiddleware';
import { MemoryDb } from './memoryDb';

async function reqJson(
  server: http.Server,
  method: string,
  path: string,
  opts: { token?: string; headers?: Record<string, string>; body?: unknown } = {}
) {
  const addr = server.address() as { port: number };
  const url = `http://127.0.0.1:${addr.port}${path}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.headers || {}),
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(url, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, json };
}

describe('Super Admin Role Packages, Account Provisioning, Official Domain Auto-Sync & Mail Auth', () => {
  it('enforces RGM Super Admin role-package creation, invites, official-domain auto-sync, property scope, and mail dispatch', async () => {
    const db = new MemoryDb();
    const sentEmails: Array<{ from: string; to: string[]; subject: string; text: string }> = [];
    let imapChecks = 0;

    const mailTransport: MailTransportDeps = {
      verifySmtp: async (cfg) => {
        if (cfg.pass !== 'secret-official-pass') throw new Error('535 Authentication failed');
      },
      sendSmtp: async (cfg, msg) => {
        if (cfg.pass !== 'secret-official-pass') throw new Error('535 Authentication failed');
        sentEmails.push({ from: cfg.user, to: msg.to, subject: msg.subject, text: msg.text });
        return { messageId: `<msg-${sentEmails.length}@retalviewgroup.com>` };
      },
      verifyAndCheckImap: async (cfg) => {
        if (cfg.pass !== 'secret-official-pass') throw new Error('IMAP auth failed');
        imapChecks += 1;
        return { totalMessages: 14, unseenMessages: 2 };
      },
    };

    const verifyIdToken: VerifyIdTokenFn = async (token) => {
      if (token === 'token-rgm') {
        return {
          uid: 'uid-rgm-owner',
          email: 'rgm@retalviewgroup.com',
          name: 'Regional GM Super Admin',
          emailVerified: true,
        };
      }
      if (token === 'token-invited-hotel') {
        return {
          uid: 'uid-hotel-cairo',
          email: 'cairo.gm@retalviewgroup.com',
          name: 'Cairo Hotel GM',
          emailVerified: true,
        };
      }
      if (token === 'token-auto-sales') {
        return {
          uid: 'uid-auto-sales',
          email: 'new.sales@retalviewgroup.com',
          name: 'Official Domain Sales',
          emailVerified: true,
        };
      }
      if (token === 'token-outsider-gmail') {
        return {
          uid: 'uid-outsider-gmail',
          email: 'stranger@gmail.com',
          name: 'Outsider',
          emailVerified: true,
        };
      }
      throw new Error('Unauthorized token');
    };

    const app = createApiApp({ db, verifyIdToken, mailTransport });
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      // 1. Bootstrap tenant -> seeds 4 default Role Packages + mail_sync_configs
      const boot = await reqJson(server, 'POST', '/api/v1/tenancy/bootstrap', { token: 'token-rgm', body: {} });
      expect(boot.status).toBe(201);
      const tenantId = boot.json.tenant.id as string;

      const wsRgm = await reqJson(server, 'GET', '/api/v1/workspace', { token: 'token-rgm' });
      expect(wsRgm.status).toBe(200);
      expect(wsRgm.json.rolePackages.length).toBe(4);
      const caiPropId = wsRgm.json.properties.find((p: { code: string }) => p.code === 'CAI-NILE').id as string;
      const hrgPropId = wsRgm.json.properties.find((p: { code: string }) => p.code === 'HRG-RIV').id as string;

      // 1b. Adding a member BEFORE mail auth is verified must log SKIPPED_UNCONFIGURED without undefined Firestore keys
      const preAuthInvite = await reqJson(server, 'POST', '/api/v1/tenancy/members', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId },
        body: {
          email: 'pending.marketing@retalviewgroup.com',
          displayName: 'Pending Marketing',
          rolePackageId: `${tenantId}_pkg_marketing_user`,
          propertyIds: [caiPropId],
          sendNotification: true,
        },
      });
      expect(preAuthInvite.status).toBe(201);
      expect(preAuthInvite.json.notificationLog.status).toBe('SKIPPED_UNCONFIGURED');
      const storedLog = (
        await db.collection<Record<string, unknown>>('mail_notifications').doc(preAuthInvite.json.notificationLog.id).get()
      ).data()!;
      expect(Object.prototype.hasOwnProperty.call(storedLog, 'providerMessageId')).toBe(false);

      // 2. Authenticate Official SMTP + IMAP Mail & Enable @retalviewgroup.com Auto-Join
      const badMailAuth = await reqJson(server, 'POST', '/api/v1/mail-sync/authenticate', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId },
        body: {
          officialDomain: 'retalviewgroup.com',
          senderEmail: 'rgm@retalviewgroup.com',
          senderName: 'RGM Command Deck',
          smtpHost: 'mail.retalviewgroup.com',
          smtpPort: 465,
          smtpSecure: true,
          imapHost: 'mail.retalviewgroup.com',
          imapPort: 993,
          imapSecure: true,
          authUsername: 'rgm@retalviewgroup.com',
          password: 'wrong-password',
          domainAutoJoinEnabled: true,
          defaultAutoJoinPackageId: `${tenantId}_pkg_sales_manager`,
          verifyConnection: true,
        },
      });
      expect(badMailAuth.status).toBe(400);
      expect(badMailAuth.json.error).toBe('MAIL_AUTH_FAILED');

      const goodMailAuth = await reqJson(server, 'POST', '/api/v1/mail-sync/authenticate', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId },
        body: {
          officialDomain: 'retalviewgroup.com',
          senderEmail: 'rgm@retalviewgroup.com',
          senderName: 'RGM Command Deck',
          smtpHost: 'mail.retalviewgroup.com',
          smtpPort: 465,
          smtpSecure: true,
          imapHost: 'mail.retalviewgroup.com',
          imapPort: 993,
          imapSecure: true,
          authUsername: 'rgm@retalviewgroup.com',
          password: 'secret-official-pass',
          domainAutoJoinEnabled: true,
          defaultAutoJoinPackageId: `${tenantId}_pkg_sales_manager`,
          verifyConnection: true,
        },
      });
      expect(goodMailAuth.status).toBe(200);
      expect(goodMailAuth.json.config.authStatus).toBe('VERIFIED');
      expect(goodMailAuth.json.verification.smtpOk).toBe(true);
      expect(goodMailAuth.json.verification.imapOk).toBe(true);
      expect(goodMailAuth.json.config.hasSavedCredentials).toBe(true);
      // Confirm password is never leaked back
      expect(JSON.stringify(goodMailAuth.json)).not.toContain('secret-official-pass');

      // 3. RGM creates a custom Role Package (never allows escalating to RGM MFA approval!)
      const customPkgRes = await reqJson(server, 'POST', '/api/v1/tenancy/role-packages', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId },
        body: {
          key: 'CAIRO_GM_PKG',
          baseRole: 'HOTEL_GM',
          nameEn: 'Cairo Operations Director',
          nameAr: 'مدير عمليات القاهرة',
          descriptionEn: 'Scoped to Cairo Nile Palace only',
          descriptionAr: 'نطاق فندق قصر النيل القاهرة فقط',
          permissions: {
            canViewCommandCenter: true,
            canEvaluateRates: true,
            canSubmitRestrictions: true,
            canLaunchPlaybooks: true,
            canImportData: false,
            canManageWebhooks: false,
            canManageFxRates: false,
            canManageProperties: false,
            canViewAuditLog: true,
          },
        },
      });
      expect(customPkgRes.status).toBe(201);
      expect(customPkgRes.json.rolePackage.permissions.canApproveRgmGates).toBe(false);
      expect(customPkgRes.json.rolePackage.permissions.canManageRolePackages).toBe(false);
      const customPkgId = customPkgRes.json.rolePackage.id as string;

      // 4. RGM Super Admin creates property-scoped Hotel GM account & sends onboarding notification
      const createMemRes = await reqJson(server, 'POST', '/api/v1/tenancy/members', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId },
        body: {
          email: 'cairo.gm@retalviewgroup.com',
          displayName: 'Cairo Hotel GM',
          rolePackageId: customPkgId,
          propertyIds: [caiPropId],
          sendNotification: true,
        },
      });
      expect(createMemRes.status).toBe(201);
      expect(createMemRes.json.member.status).toBe('INVITED');
      expect(createMemRes.json.notificationLog.status).toBe('SENT');
      expect(sentEmails.some((m) => m.to.includes('cairo.gm@retalviewgroup.com'))).toBe(true);

      // 5. Invited Cairo Hotel GM signs in -> auto-activates & sees ONLY Cairo property + cannot access Hurghada or Super Admin endpoints!
      const wsCairo = await reqJson(server, 'GET', '/api/v1/workspace', { token: 'token-invited-hotel' });
      expect(wsCairo.status).toBe(200);
      expect(wsCairo.json.initialized).toBe(true);
      expect(wsCairo.json.membership.status).toBe('ACTIVE');
      expect(wsCairo.json.properties.map((p: { id: string }) => p.id)).toEqual([caiPropId]);
      expect(wsCairo.json.mailSyncConfig).toBeUndefined();

      const blockedHrgEval = await reqJson(server, 'POST', '/api/v1/conflicts/evaluate', {
        token: 'token-invited-hotel',
        headers: { 'x-tenant-id': tenantId },
        body: {
          propertyId: hrgPropId,
          proposedPipelineId: 'x',
          competingPipelineId: 'y',
          currency: 'USD',
          barReferenceMajor: '200',
          proposedRateMajor: '150',
          checkInDate: '2026-07-01',
          checkOutDate: '2026-07-04',
          rooms: 5,
          nights: 3,
          fences: {},
        },
      });
      expect(blockedHrgEval.status).toBe(403);
      expect(blockedHrgEval.json.error).toBe('PROPERTY_SCOPE_DENIED');

      const blockedImport = await reqJson(server, 'POST', '/api/v1/imports/leads', {
        token: 'token-invited-hotel',
        headers: { 'x-tenant-id': tenantId },
        body: { propertyId: caiPropId, csvContent: '' },
      });
      expect(blockedImport.status).toBe(403);
      expect(blockedImport.json.error).toBe('FORBIDDEN_PACKAGE_PERMISSION');

      const blockedRoleAdmin = await reqJson(server, 'POST', '/api/v1/tenancy/members', {
        token: 'token-invited-hotel',
        headers: { 'x-tenant-id': tenantId },
        body: {
          email: 'other@retalviewgroup.com',
          displayName: 'Unauthorized',
          rolePackageId: customPkgId,
          propertyIds: [],
        },
      });
      expect(blockedRoleAdmin.status).toBe(403);
      expect(blockedRoleAdmin.json.error).toBe('ROLE_FORBIDDEN_RGM_ONLY');

      // 6. Unlisted @retalviewgroup.com official-domain login auto-joins SALES_MANAGER package & notifies RGM!
      const wsAuto = await reqJson(server, 'GET', '/api/v1/workspace', { token: 'token-auto-sales' });
      expect(wsAuto.status).toBe(200);
      expect(wsAuto.json.initialized).toBe(true);
      expect(wsAuto.json.membership.role).toBe('SALES_MANAGER');
      expect(wsAuto.json.membership.autoSyncedDomain).toBe(true);
      expect(wsAuto.json.auditLogs).toEqual([]); // SALES_MANAGER has canViewAuditLog=false

      // Non-official unlisted email does NOT auto-join
      const wsOutsider = await reqJson(server, 'GET', '/api/v1/workspace', { token: 'token-outsider-gmail' });
      expect(wsOutsider.status).toBe(200);
      expect(wsOutsider.json.initialized).toBe(false);

      // 7. Manual Domain & Inbox Sync + Test Email
      const syncRes = await reqJson(server, 'POST', '/api/v1/mail-sync/sync-now', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId },
        body: { testRecipientEmail: 'rgm@retalviewgroup.com' },
      });
      expect(syncRes.status).toBe(200);
      expect(syncRes.json.matchedOfficialCount).toBeGreaterThanOrEqual(3);
      expect(syncRes.json.imapStats).toEqual({ totalMessages: 14, unseenMessages: 2 });
      expect(syncRes.json.testMailLog.status).toBe('SENT');
      expect(imapChecks).toBeGreaterThanOrEqual(2);

      // 8. Suspending an account immediately revokes API access
      const suspendRes = await reqJson(
        server,
        'PATCH',
        `/api/v1/tenancy/members/${tenantId}_uid-auto-sales`,
        {
          token: 'token-rgm',
          headers: { 'x-tenant-id': tenantId },
          body: { status: 'SUSPENDED' },
        }
      );
      expect(suspendRes.status).toBe(200);
      expect(suspendRes.json.member.status).toBe('SUSPENDED');

      const blockedSuspended = await reqJson(server, 'GET', '/api/v1/workspace', { token: 'token-auto-sales' });
      expect(blockedSuspended.status).toBe(403);
      expect(blockedSuspended.json.error).toBe('ACCOUNT_SUSPENDED');

      // 9. Policy-only save (verifyConnection: false) preserves VERIFIED credentials & skips SMTP/IMAP checks
      const cfgBeforeRes = await reqJson(server, 'GET', '/api/v1/mail-sync/config', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId },
      });
      expect(cfgBeforeRes.status).toBe(200);
      const beforeCfg = cfgBeforeRes.json.config;
      const imapChecksBefore = imapChecks;

      const policyOnlyRes = await reqJson(server, 'POST', '/api/v1/mail-sync/authenticate', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId },
        body: {
          officialDomain: beforeCfg.officialDomain,
          senderEmail: beforeCfg.senderEmail,
          senderName: beforeCfg.senderName,
          smtpHost: beforeCfg.smtpHost,
          smtpPort: beforeCfg.smtpPort,
          smtpSecure: beforeCfg.smtpSecure,
          imapHost: beforeCfg.imapHost,
          imapPort: beforeCfg.imapPort,
          imapSecure: beforeCfg.imapSecure,
          authUsername: beforeCfg.authUsername,
          useEnvSecret: true,
          verifyImap: true,
          domainAutoJoinEnabled: false,
          defaultAutoJoinPackageId: beforeCfg.defaultAutoJoinPackageId,
          notifyOnAccountCreated: false,
          notifyOnPendingRgm: true,
          notifyOnRgmDecision: true,
          notifyOnGuardrailPause: true,
          verifyConnection: false,
        },
      });
      expect(policyOnlyRes.status).toBe(200);
      expect(policyOnlyRes.json.config.authStatus).toBe('VERIFIED');
      expect(policyOnlyRes.json.config.hasSavedCredentials).toBe(true);
      expect(policyOnlyRes.json.config.domainAutoJoinEnabled).toBe(false);
      expect(policyOnlyRes.json.verification.smtpOk).toBe(false);
      expect(imapChecks).toBe(imapChecksBefore);

      // 10. verifyImap: false marks SMTP verified cleanly without calling IMAP
      const smtpOnlyRes = await reqJson(server, 'POST', '/api/v1/mail-sync/authenticate', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId },
        body: {
          officialDomain: beforeCfg.officialDomain,
          senderEmail: beforeCfg.senderEmail,
          senderName: beforeCfg.senderName,
          smtpHost: beforeCfg.smtpHost,
          smtpPort: 587,
          smtpSecure: true,
          imapHost: beforeCfg.imapHost,
          imapPort: beforeCfg.imapPort,
          imapSecure: beforeCfg.imapSecure,
          authUsername: beforeCfg.authUsername,
          useEnvSecret: false,
          verifyImap: false,
          domainAutoJoinEnabled: true,
          defaultAutoJoinPackageId: beforeCfg.defaultAutoJoinPackageId,
          notifyOnAccountCreated: true,
          notifyOnPendingRgm: true,
          notifyOnRgmDecision: true,
          notifyOnGuardrailPause: true,
          verifyConnection: true,
        },
      });
      expect(smtpOnlyRes.status).toBe(200);
      expect(smtpOnlyRes.json.verification.smtpOk).toBe(true);
      expect(smtpOnlyRes.json.verification.imapOk).toBe(false);
      expect(smtpOnlyRes.json.config.verifyImap).toBe(false);
      expect(smtpOnlyRes.json.config.authStatus).toBe('VERIFIED');
      expect(imapChecks).toBe(imapChecksBefore);

      const syncSmtpOnlyRes = await reqJson(server, 'POST', '/api/v1/mail-sync/sync-now', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId },
        body: {},
      });
      expect(syncSmtpOnlyRes.status).toBe(200);
      expect(syncSmtpOnlyRes.json.imapStats).toBeNull();
      expect(imapChecks).toBe(imapChecksBefore);
    } finally {
      server.close();
    }
  });

  it('persists AUTH_ERROR, lastError, and non-secret policy fields when MAIL_AUTH_FAILED occurs', async () => {
    const db2 = new MemoryDb();
    const app2 = createApiApp({
      db: db2,
      verifyIdToken: async () => ({
        uid: 'uid-rgm-autherr',
        email: 'rgm@retalviewgroup.com',
        name: 'RGM Admin',
        emailVerified: true,
      }),
      mailTransport: {
        verifySmtp: async () => {
          throw new Error('Invalid login: 535 Incorrect authentication data');
        },
        verifyAndCheckImap: async () => ({ totalMessages: 0, unseenMessages: 0 }),
        sendSmtp: async () => ({ messageId: 'unused' }),
      },
    });
    const server2 = app2.listen(0);
    try {
      const bootRes = await reqJson(server2, 'POST', '/api/v1/tenancy/bootstrap', {
        token: 'token-rgm',
        body: {},
      });
      expect([200, 201]).toContain(bootRes.status);
      const tenantId2 = bootRes.json.tenant.id as string;

      const cfgRes = await reqJson(server2, 'GET', '/api/v1/mail-sync/config', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId2 },
      });
      expect(cfgRes.status).toBe(200);
      const cfg0 = cfgRes.json.config;
      expect(cfg0.officialDomain).toBe('retalview-rgm.store');
      expect(cfg0.senderEmail).toBe('khatab@retalview-rgm.store');
      expect(cfg0.smtpHost).toBe('smtp.hostinger.com');
      expect(cfg0.imapHost).toBe('imap.hostinger.com');

      const authFailRes = await reqJson(server2, 'POST', '/api/v1/mail-sync/authenticate', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId2 },
        body: {
          officialDomain: cfg0.officialDomain,
          senderEmail: cfg0.senderEmail,
          senderName: cfg0.senderName,
          smtpHost: cfg0.smtpHost,
          smtpPort: 587,
          smtpSecure: true,
          imapHost: cfg0.imapHost,
          imapPort: cfg0.imapPort,
          imapSecure: cfg0.imapSecure,
          authUsername: cfg0.authUsername,
          password: 'wrong-password',
          useEnvSecret: false,
          verifyImap: false,
          domainAutoJoinEnabled: true,
          defaultAutoJoinPackageId: cfg0.defaultAutoJoinPackageId,
          notifyOnAccountCreated: true,
          notifyOnPendingRgm: true,
          notifyOnRgmDecision: true,
          notifyOnGuardrailPause: true,
          verifyConnection: true,
        },
      });
      expect(authFailRes.status).toBe(400);
      expect(authFailRes.json.error).toBe('MAIL_AUTH_FAILED');
      expect(String(authFailRes.json.message)).toContain('535 Incorrect authentication data');

      const afterFailCfgRes = await reqJson(server2, 'GET', '/api/v1/mail-sync/config', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId2 },
      });
      expect(afterFailCfgRes.status).toBe(200);
      expect(afterFailCfgRes.json.config.authStatus).toBe('AUTH_ERROR');
      expect(String(afterFailCfgRes.json.config.lastError)).toContain('535 Incorrect authentication data');
      expect(afterFailCfgRes.json.config.verifyImap).toBe(false);
      expect(afterFailCfgRes.json.config.smtpPort).toBe(587);
      expect(afterFailCfgRes.json.config.smtpSecure).toBe(false);
      expect(afterFailCfgRes.json.config.domainAutoJoinEnabled).toBe(true);
    } finally {
      server2.close();
    }
  });

  it('auto-provisions khatab@retalview-rgm.store as Super Admin, migrates legacy retalviewgroup.com defaults, and rejects malformed webhook rates with 400', async () => {
    const db3 = new MemoryDb();
    const app3 = createApiApp({
      db: db3,
      verifyIdToken: async (token) => {
        if (token === 'token-owner') {
          return {
            uid: 'uid-owner-gmail',
            email: 'moh.khattab23@gmail.com',
            name: 'Owner',
            emailVerified: true,
          };
        }
        if (token === 'token-khatab') {
          return {
            uid: 'uid-khatab-store',
            email: 'khatab@retalview-rgm.store',
            name: 'Khatab Admin',
            emailVerified: true,
          };
        }
        throw new Error('Bad token');
      },
    });
    const server3 = app3.listen(0);
    try {
      // Seed a legacy tenant with old retalviewgroup.com defaults & stale AUTH_ERROR
      const boot3 = await reqJson(server3, 'POST', '/api/v1/tenancy/bootstrap', {
        token: 'token-owner',
        body: {},
      });
      expect([200, 201]).toContain(boot3.status);
      const tId = boot3.json.tenant.id as string;

      // Simulate legacy unverified state in Firestore before upgrade
      await db3.collection<Record<string, unknown>>('tenants').doc(tId).update({
        officialDomain: 'retalviewgroup.com',
      });
      await db3.collection<Record<string, unknown>>('mail_sync_configs').doc(tId).update({
        officialDomain: 'retalviewgroup.com',
        senderEmail: 'rgm@retalviewgroup.com',
        smtpHost: 'mail.retalviewgroup.com',
        imapHost: 'mail.retalviewgroup.com',
        authUsername: 'rgm@retalviewgroup.com',
        authStatus: 'AUTH_ERROR',
        lastError: '535 Incorrect authentication data',
      });

      // Loading workspace automatically upgrades legacy defaults to retalview-rgm.store + Hostinger + clears stale AUTH_ERROR
      const ownerWs = await reqJson(server3, 'GET', '/api/v1/workspace', { token: 'token-owner' });
      expect(ownerWs.status).toBe(200);
      expect(ownerWs.json.tenant.officialDomain).toBe('retalview-rgm.store');
      expect(ownerWs.json.mailSyncConfig.officialDomain).toBe('retalview-rgm.store');
      expect(ownerWs.json.mailSyncConfig.senderEmail).toBe('khatab@retalview-rgm.store');
      expect(ownerWs.json.mailSyncConfig.smtpHost).toBe('smtp.hostinger.com');
      expect(ownerWs.json.mailSyncConfig.imapHost).toBe('imap.hostinger.com');
      expect(ownerWs.json.mailSyncConfig.authStatus).toBe('UNCONFIGURED');
      expect(ownerWs.json.mailSyncConfig.lastError).toBe('');

      // Signing in as khatab@retalview-rgm.store activates full REGIONAL_GM Super Admin access
      const khatabWs = await reqJson(server3, 'GET', '/api/v1/workspace', { token: 'token-khatab' });
      expect(khatabWs.status).toBe(200);
      expect(khatabWs.json.initialized).toBe(true);
      expect(khatabWs.json.membership.email).toBe('khatab@retalview-rgm.store');
      expect(khatabWs.json.membership.role).toBe('REGIONAL_GM');
      expect(khatabWs.json.membership.status).toBe('ACTIVE');
      expect(khatabWs.json.effectivePermissions.canManageMailAuth).toBe(true);
      expect(khatabWs.json.effectivePermissions.canManageRolePackages).toBe(true);

      // Malformed webhook monetary string returns 400 INVALID_MONETARY_VALUE instead of 500
      const badWhPayload = { tenantId: tId, proposedRate: 'not-a-number' };
      const signedBad = await reqJson(server3, 'POST', '/api/v1/webhooks/test-sign', {
        token: 'token-khatab',
        headers: { 'x-tenant-id': tId },
        body: badWhPayload,
      });
      expect(signedBad.status).toBe(200);

      const badWhRes = await reqJson(server3, 'POST', '/api/v1/webhooks/inbound/website_form', {
        headers: {
          'x-rgm-tenant-id': tId,
          'x-rgm-timestamp': signedBad.json.timestamp,
          'x-rgm-nonce': signedBad.json.nonce,
          'x-rgm-signature': signedBad.json.signature,
        },
        body: badWhPayload,
      });
      expect(badWhRes.status).toBe(400);
      expect(badWhRes.json.error).toBe('INVALID_MONETARY_VALUE');
    } finally {
      server3.close();
    }
  });
});
