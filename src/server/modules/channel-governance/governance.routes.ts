import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../../core/dbTypes';
import { asyncHandler, paramStr, parseBody } from '../../core/httpUtils';
import type { MailTransportDeps } from '../mail/mail.service';
import {
  decideChannelRestriction,
  enrollTotpMfa,
  submitChannelRestriction,
  verifyTotpMfaEnrollment,
} from './governance.service';

export function createGovernanceRouter(deps: {
  db: DbAdapter;
  requireAuth: RequestHandler;
  requireTenant: RequestHandler;
  mailTransport?: MailTransportDeps;
}) {
  const { db, requireAuth, requireTenant, mailTransport } = deps;
  const router = Router();

  router.post(
    '/mfa/enroll',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const result = await enrollTotpMfa(db, req.identity!);
      res.json(result);
    })
  );

  router.post(
    '/mfa/verify',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const data = parseBody(z.object({ code: z.string().regex(/^\d{6}$/) }), req.body);
      const result = await verifyTotpMfaEnrollment(
        db,
        req.tenant!,
        req.membership!,
        req.identity!.uid,
        data.code
      );
      res.json(result);
    })
  );

  router.post(
    '/channel-restrictions',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        propertyId: z.string().min(1),
        channelId: z.string().min(1),
        conflictId: z.string().optional(),
        action: z.enum(['PAUSE', 'CAP', 'BAR']),
        reasonCode: z.string().min(2).max(80),
        reasonNote: z.string().min(5).max(1000),
        currency: z.enum(['EGP', 'USD', 'EUR']),
        projectedProfitDeltaMajor: z.string().default('0'),
        expiresAt: z.string().min(10).max(64),
      });
      const data = parseBody(schema, req.body);
      const result = await submitChannelRestriction(
        db,
        req.tenant!,
        req.membership!,
        req.identity!.uid,
        data,
        mailTransport
      );
      res.status(201).json(result);
    })
  );

  router.post(
    '/channel-restrictions/:id/decision',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        decision: z.enum(['APPROVED', 'REJECTED']),
        decisionNote: z.string().min(4).max(1000),
        expiresAt: z.string().min(10).max(64).optional(),
        totpCode: z.string().regex(/^\d{6}$/),
      });
      const data = parseBody(schema, req.body);
      const result = await decideChannelRestriction(
        db,
        req.tenant!,
        req.membership!,
        req.identity!.uid,
        paramStr(req.params.id),
        data,
        mailTransport
      );
      res.json(result);
    })
  );

  return router;
}
