import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { DbAdapter } from '../../core/dbTypes';
import { asyncHandler, paramStr, parseBody } from '../../core/httpUtils';
import type { MailTransportDeps } from '../mail/mail.service';
import {
  bootstrapTenantPortfolio,
  createMemberAccount,
  createOrUpdateRolePackage,
  createPropertyInTenant,
  deleteMemberAccount,
  getWorkspaceSnapshot,
  switchOwnerSandboxRole,
  updateMemberAccount,
} from './tenancy.service';

export function createTenancyRouter(deps: {
  db: DbAdapter;
  requireAuth: RequestHandler;
  requireTenant: RequestHandler;
  mailTransport?: MailTransportDeps;
}) {
  const { db, requireAuth, requireTenant, mailTransport } = deps;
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
      const snapshot = await getWorkspaceSnapshot(db, req.identity!, requestedTenantId, mailTransport);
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
    '/tenancy/role-packages',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        key: z.string().min(2).max(48),
        baseRole: z.enum(['HOTEL_GM', 'SALES_MANAGER', 'MARKETING_USER']),
        nameEn: z.string().min(2).max(120),
        nameAr: z.string().min(2).max(120),
        descriptionEn: z.string().min(4).max(320),
        descriptionAr: z.string().min(4).max(320),
        permissions: z.object({
          canViewCommandCenter: z.boolean().optional(),
          canEvaluateRates: z.boolean().optional(),
          canSubmitRestrictions: z.boolean().optional(),
          canLaunchPlaybooks: z.boolean().optional(),
          canImportData: z.boolean().optional(),
          canManageWebhooks: z.boolean().optional(),
          canManageFxRates: z.boolean().optional(),
          canManageProperties: z.boolean().optional(),
          canViewAuditLog: z.boolean().optional(),
        }),
      });
      const data = parseBody(schema, req.body);
      const result = await createOrUpdateRolePackage(
        db,
        req.tenant!,
        req.membership!,
        req.identity!.uid,
        data
      );
      res.status(201).json(result);
    })
  );

  router.post(
    '/tenancy/members',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        email: z.string().email().max(160),
        displayName: z.string().min(2).max(120),
        rolePackageId: z.string().min(2).max(120),
        propertyIds: z.array(z.string()).default([]),
        sendNotification: z.boolean().default(true),
      });
      const data = parseBody(schema, req.body);
      const result = await createMemberAccount(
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

  router.patch(
    '/tenancy/members/:memberId',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const schema = z.object({
        rolePackageId: z.string().min(2).max(120).optional(),
        propertyIds: z.array(z.string()).optional(),
        status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
        displayName: z.string().min(2).max(120).optional(),
      });
      const data = parseBody(schema, req.body);
      const result = await updateMemberAccount(
        db,
        req.tenant!,
        req.membership!,
        req.identity!.uid,
        paramStr(req.params.memberId),
        data,
        mailTransport
      );
      res.json(result);
    })
  );

  router.delete(
    '/tenancy/members/:memberId',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      const result = await deleteMemberAccount(
        db,
        req.tenant!,
        req.membership!,
        req.identity!.uid,
        paramStr(req.params.memberId)
      );
      res.json(result);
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
