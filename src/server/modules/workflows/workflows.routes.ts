import crypto from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../../core/dbTypes';
import { asyncHandler, paramStr, parseBody } from '../../core/httpUtils';
import { launchPlaybookRun, sweepAllotmentCutoffs } from './playbook.service';

export function createWorkflowsRouter(deps: {
  db: DbAdapter;
  requireAuth: RequestHandler;
  requireTenant: RequestHandler;
}) {
  const { db, requireAuth, requireTenant } = deps;
  const router = Router();

  router.post(
    '/workflows/playbooks/:id/launch',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        propertyId: z.string().min(1),
        idempotencyKey: z.string().min(4).max(160).optional(),
        payload: z.record(z.unknown()).default({}),
      });
      const data = parseBody(schema, req.body);
      const tenant = req.tenant!;
      const result = await launchPlaybookRun(db, {
        tenantId: tenant.id,
        playbookId: paramStr(req.params.id),
        propertyId: data.propertyId,
        actorUid: req.identity!.uid,
        actorRole: req.membership!.role,
        idempotencyKey:
          data.idempotencyKey || `run_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        payload: data.payload,
        ownerUid: tenant.ownerUid,
        memberUids: tenant.memberUids,
      });
      res.json(result);
    })
  );

  router.post(
    '/workflows/cutoff-sweep',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const result = await sweepAllotmentCutoffs(db, req.tenant!.id, req.identity!.uid);
      res.json(result);
    })
  );

  return router;
}
