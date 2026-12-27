import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { CurrencyCode } from '../../../shared/types';
import type { DbAdapter } from '../../core/dbTypes';
import { asyncHandler, parseBody } from '../../core/httpUtils';
import { buildCommandCenterReport, updateFxSnapshot } from './reporting.service';

export function createReportingRouter(deps: {
  db: DbAdapter;
  requireAuth: RequestHandler;
  requireTenant: RequestHandler;
}) {
  const { db, requireAuth, requireTenant } = deps;
  const router = Router();

  router.post(
    '/fx-rates',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        baseCurrency: z.enum(['EGP', 'USD', 'EUR']),
        quoteCurrency: z.enum(['EGP', 'USD', 'EUR']),
        rateMicros: z.number().int().min(1000).max(500_000_000),
        effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        source: z.string().min(2).max(60).default('Treasury Snapshot'),
      });
      const data = parseBody(schema, req.body);
      const result = await updateFxSnapshot(
        db,
        req.tenant!,
        req.membership!,
        req.identity!.uid,
        data
      );
      res.json(result);
    })
  );

  router.get(
    '/reports/rgm-command-center',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const curRaw = String(req.query.currency || req.tenant!.baseCurrency || 'EGP').toUpperCase();
      const reportingCurrency = (['EGP', 'USD', 'EUR'].includes(curRaw) ? curRaw : 'EGP') as CurrencyCode;
      const report = await buildCommandCenterReport(db, req.tenant!.id, reportingCurrency, req.membership);
      res.json(report);
    })
  );

  return router;
}
