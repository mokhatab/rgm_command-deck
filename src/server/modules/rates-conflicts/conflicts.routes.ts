import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../../core/dbTypes';
import { asyncHandler, paramStr, parseBody } from '../../core/httpUtils';
import { evaluateConflictProposal, overrideConflictWithRgmMfa } from './conflicts.service';

export function createConflictsRouter(deps: {
  db: DbAdapter;
  requireAuth: RequestHandler;
  requireTenant: RequestHandler;
}) {
  const { db, requireAuth, requireTenant } = deps;
  const router = Router();

  router.post(
    '/conflicts/evaluate',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        propertyId: z.string().min(1),
        proposedPipelineId: z.string().min(1),
        competingPipelineId: z.string().min(1),
        currency: z.enum(['EGP', 'USD', 'EUR']),
        barReferenceMajor: z.string().min(1),
        proposedRateMajor: z.string().min(1),
        allowedVarianceBps: z.number().int().min(0).max(8000).default(2000),
        isSpecialRate: z.boolean().default(true),
        checkInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        checkOutDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        rooms: z.number().int().min(1).max(1000),
        nights: z.number().int().min(1).max(365),
        fbRevMajor: z.string().default('0'),
        campaignCostMajor: z.string().default('0'),
        fences: z.object({
          pipelineId: z.string().optional(),
          marketSegment: z.string().optional(),
          validFrom: z.string().optional(),
          validTo: z.string().optional(),
          allotmentCap: z.number().int().optional(),
          roomsSold: z.number().int().optional(),
          minStay: z.number().int().optional(),
          nonPublicFlag: z.boolean().optional(),
          cutoffReleaseDays: z.number().int().optional(),
          minFbSpendMinor: z.number().int().optional(),
        }),
        persist: z.boolean().default(true),
      });
      const data = parseBody(schema, req.body);
      const result = await evaluateConflictProposal(
        db,
        req.tenant!,
        req.membership!,
        req.identity!.uid,
        data
      );
      res.json(result);
    })
  );

  router.post(
    '/conflicts/:id/override',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        decision: z.enum(['APPROVED_OVERRIDE', 'REJECTED']),
        reasonNote: z.string().min(5).max(500),
        totpCode: z.string().regex(/^\d{6}$/),
      });
      const data = parseBody(schema, req.body);
      const result = await overrideConflictWithRgmMfa(
        db,
        req.tenant!,
        req.membership!,
        req.identity!.uid,
        paramStr(req.params.id),
        data
      );
      res.json(result);
    })
  );

  return router;
}
