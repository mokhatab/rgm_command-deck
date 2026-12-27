import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../../core/dbTypes';
import { asyncHandler, parseBody } from '../../core/httpUtils';
import {
  bootstrapTenantPortfolio,
  createPropertyInTenant,
  getWorkspaceSnapshot,
  switchOwnerSandboxRole,
} from './tenancy.service';

export function createTenancyRouter(deps: {
  db: DbAdapter;
  requireAuth: RequestHandler;
  requireTenant: RequestHandler;
}) {
  const { db, requireAuth, requireTenant } = deps;
  const router = Router();

  router.post(
    '/tenancy/bootstrap',
    requireAuth,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        nameEn: z.string().min(2).max(160).optional(),
        nameAr: z.string().min(2).max(160).optional(),
      });
      const data = parseBody(schema, req.body || {});
      const result = await bootstrapTenantPortfolio(db, req.identity!, data.nameEn, data.nameAr);
      res.status(result.seeded ? 201 : 200).json(result);
    })
  );

  router.get(
    '/workspace',
    requireAuth,
    asyncHandler(async (req, res) => {
      const requestedTenantId = req.query.tenantId as string | undefined;
      const snapshot = await getWorkspaceSnapshot(db, req.identity!.uid, requestedTenantId);
      res.json(snapshot);
    })
  );

  router.post(
    '/tenancy/properties',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        code: z.string().min(2).max(20),
        nameEn: z.string().min(2).max(120),
        nameAr: z.string().min(2).max(120),
        cityEn: z.string().min(2).max(80),
        cityAr: z.string().min(2).max(80),
        totalRooms: z.number().int().min(5).max(5000),
        occupiedRooms: z.number().int().min(0).max(5000),
        baseCurrency: z.enum(['EGP', 'USD', 'EUR']),
        variableCostPerRoomMajor: z.string().min(1),
        barDefaultMajor: z.string().min(1),
      });
      const data = parseBody(schema, req.body);
      const created = await createPropertyInTenant(
        db,
        req.tenant!,
        req.membership!,
        req.identity!.uid,
        data
      );
      res.status(201).json(created);
    })
  );

  router.post(
    '/tenancy/members/self-role',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        role: z.enum(['REGIONAL_GM', 'HOTEL_GM', 'SALES_MANAGER', 'MARKETING_USER']),
      });
      const data = parseBody(schema, req.body);
      const result = await switchOwnerSandboxRole(
        db,
        req.tenant!,
        req.membership!,
        req.identity!.uid,
        data.role
      );
      res.json(result);
    })
  );

  return router;
}
