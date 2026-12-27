import crypto from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { ImportType } from '../../../shared/types';
import type { AuthedRequest } from '../../core/authMiddleware';
import type { DbAdapter } from '../../core/dbTypes';
import { ApiError, asyncHandler, paramStr, parseBody } from '../../core/httpUtils';
import { assertPackagePermission, assertPropertyAccess } from '../../core/permissions';
import {
  ingestSignedWebhook,
  processImportBatch,
  resolveQuarantineRow,
  signWebhookTestPayload,
} from './import.service';

const VALID_IMPORT_TYPES = new Set<ImportType>(['bookings', 'pnl', 'leads', 'rate_sheets']);

export function createImportsRouter(deps: {
  db: DbAdapter;
  requireAuth: RequestHandler;
  requireTenant: RequestHandler;
}) {
  const { db, requireAuth, requireTenant } = deps;
  const router = Router();

  router.post(
    '/imports/:type',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      assertPackagePermission(req.membership!, 'canImportData');
      const importType = paramStr(req.params.type) as ImportType;
      if (!VALID_IMPORT_TYPES.has(importType)) {
        throw new ApiError(400, 'INVALID_IMPORT_TYPE', `Allowed: ${Array.from(VALID_IMPORT_TYPES).join(', ')}`);
      }
      const schema = z.object({
        propertyId: z.string().min(1),
        idempotencyKey: z.string().min(4).max(160).optional(),
        fileName: z.string().min(1).max(200).default(`${importType}.csv`),
        csvContent: z.string().optional(),
        xlsxBase64: z.string().optional(),
      });
      const data = parseBody(schema, req.body);
      assertPropertyAccess(req.membership!, data.propertyId);
      const tenant = req.tenant!;
      const result = await processImportBatch(db, {
        tenantId: tenant.id,
        propertyId: data.propertyId,
        importType,
        idempotencyKey: data.idempotencyKey || `imp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        fileName: data.fileName,
        csvContent: data.csvContent,
        xlsxBase64: data.xlsxBase64,
        actorUid: req.identity!.uid,
        actorRole: req.membership!.role,
        ownerUid: tenant.ownerUid,
        memberUids: tenant.memberUids,
      });
      res.json(result);
    })
  );

  router.post(
    '/imports/quarantine/:rowId/resolve',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      assertPackagePermission(req.membership!, 'canImportData');
      const data = parseBody(z.object({ status: z.enum(['REPROCESSED', 'DISMISSED']) }), req.body);
      const result = await resolveQuarantineRow(
        db,
        req.tenant!.id,
        paramStr(req.params.rowId),
        data.status
      );
      res.json(result);
    })
  );

  router.post(
    '/webhooks/test-sign',
    requireAuth,
    requireTenant,
    asyncHandler(async (req, res) => {
      assertPackagePermission(req.membership!, 'canManageWebhooks');
      const signed = await signWebhookTestPayload(db, req.tenant!.id, req.body);
      res.json(signed);
    })
  );

  router.post(
    '/webhooks/inbound/:source',
    asyncHandler(async (req: AuthedRequest, res) => {
      const source = paramStr(req.params.source).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
      const bodyObj = (typeof req.body === 'object' && req.body ? req.body : {}) as Record<string, unknown>;
      const tenantId =
        (req.headers['x-rgm-tenant-id'] as string | undefined) ||
        (typeof bodyObj.tenantId === 'string' ? bodyObj.tenantId : undefined);
      const result = await ingestSignedWebhook(db, {
        source,
        tenantId,
        timestamp: req.headers['x-rgm-timestamp'] as string | undefined,
        nonce: req.headers['x-rgm-nonce'] as string | undefined,
        signature: req.headers['x-rgm-signature'] as string | undefined,
        rawBody: req.rawBody ?? JSON.stringify(bodyObj),
        body: bodyObj,
      });
      res.status(200).json(result);
    })
  );

  return router;
}
