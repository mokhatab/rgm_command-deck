import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../../core/dbTypes';
import { asyncHandler, parseBody } from '../../core/httpUtils';
import { assertSuperAdminRgm } from '../../core/permissions';
import {
  authenticateAndSaveMailConfig,
  getOrInitMailSyncConfig,
  syncOfficialDomainAndInbox,
  type MailTransportDeps,
} from './mail.service';
import type { MailNotificationLog } from '../../../shared/types';

export function createMailRouter(deps: {
  db: DbAdapter;
  requireAuth: RequestHandler;
  requireTenant: RequestHandler;
  mailTransport?: MailTransportDeps;
}) {
  const { db, requireAuth, requireTenant, mailTransport } = deps;
  const router = Router();

  router.get(
    '/mail-sync/config',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      assertSuperAdminRgm(req.membership!);
      const [config, logsSnap] = await Promise.all([
        getOrInitMailSyncConfig(db, req.tenant!),
        db
          .collection<MailNotificationLog>('mail_notifications')
          .where('tenantId', '==', req.tenant!.id)
          .limit(40)
          .get(),
      ]);
      const notifications = logsSnap.docs
        .map((d) => d.data()!)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      res.json({ config, notifications });
    })
  );

  router.post(
    '/mail-sync/authenticate',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        officialDomain: z.string().min(3).max(120),
        senderEmail: z.string().email().max(160),
        senderName: z.string().min(2).max(120),
        smtpHost: z.string().min(3).max(120),
        smtpPort: z.number().int().min(1).max(65535),
        smtpSecure: z.boolean(),
        imapHost: z.string().min(3).max(120),
        imapPort: z.number().int().min(1).max(65535),
        imapSecure: z.boolean(),
        authUsername: z.string().min(3).max(160),
        password: z.string().max(256).optional(),
        useEnvSecret: z.boolean().optional(),
        domainAutoJoinEnabled: z.boolean().default(false),
        defaultAutoJoinPackageId: z.string().min(3).max(160),
        notifyOnAccountCreated: z.boolean().default(true),
        notifyOnPendingRgm: z.boolean().default(true),
        notifyOnRgmDecision: z.boolean().default(true),
        notifyOnGuardrailPause: z.boolean().default(true),
        verifyConnection: z.boolean().default(true),
        verifyImap: z.boolean().default(true),
      });
      const data = parseBody(schema, req.body);
      const result = await authenticateAndSaveMailConfig(
        db,
        req.tenant!,
        req.membership!,
        req.identity!.uid,
        data,
        mailTransport
      );
      res.json(result);
    })
  );

  router.post(
    '/mail-sync/sync-now',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        testRecipientEmail: z.string().email().max(160).optional(),
      });
      const data = parseBody(schema, req.body || {});
      const result = await syncOfficialDomainAndInbox(
        db,
        req.tenant!,
        req.membership!,
        req.identity!.uid,
        data,
        mailTransport
      );
      res.json(result);
    })
  );

  return router;
}
