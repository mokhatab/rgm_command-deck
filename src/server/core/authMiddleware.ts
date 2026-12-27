import type { NextFunction, Request, Response } from 'express';
import type { Membership, Tenant } from '../../shared/types';
import type { MailTransportDeps } from '../modules/mail/mail.service';
import { resolveOrSyncMemberForIdentity } from '../modules/tenancy/tenancy.service';
import type { DbAdapter } from './dbTypes';

export interface VerifiedIdentity {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
  emailVerified?: boolean;
  authTime?: number;
}

export type VerifyIdTokenFn = (token: string) => Promise<VerifiedIdentity>;

export interface AuthedRequest extends Request {
  identity?: VerifiedIdentity;
  tenant?: Tenant;
  membership?: Membership;
  rawBody?: string;
}

export function createAuthMiddleware(verifyIdToken: VerifyIdTokenFn) {
  return async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
    try {
      const header = req.headers.authorization || '';
      if (!header.startsWith('Bearer ')) {
        res.status(401).json({ error: 'UNAUTHENTICATED', message: 'Missing Bearer Firebase ID token' });
        return;
      }
      const token = header.slice('Bearer '.length).trim();
      if (!token) {
        res.status(401).json({ error: 'UNAUTHENTICATED', message: 'Empty Firebase ID token' });
        return;
      }
      req.identity = await verifyIdToken(token);
      next();
    } catch (err) {
      res.status(401).json({
        error: 'INVALID_TOKEN',
        message: err instanceof Error ? err.message : 'Firebase ID token verification failed',
      });
    }
  };
}

export function createTenantMiddleware(db: DbAdapter, mailTransport?: MailTransportDeps) {
  return async function requireTenant(req: AuthedRequest, res: Response, next: NextFunction) {
    try {
      const identity = req.identity;
      if (!identity) {
        res.status(401).json({ error: 'UNAUTHENTICATED' });
        return;
      }
      const requestedTenantId =
        (req.headers['x-tenant-id'] as string | undefined) ||
        (req.query.tenantId as string | undefined) ||
        (typeof req.body === 'object' && req.body ? (req.body.tenantId as string | undefined) : undefined);

      const resolved = await resolveOrSyncMemberForIdentity(db, identity, requestedTenantId, mailTransport);
      if (!resolved) {
        res.status(403).json({
          error: 'TENANT_ACCESS_DENIED',
          message: 'Caller does not hold an active membership for this tenant',
        });
        return;
      }

      if (resolved.membership.status === 'SUSPENDED') {
        res.status(403).json({
          error: 'ACCOUNT_SUSPENDED',
          message: 'Your role account has been suspended by the RGM Super Admin.',
        });
        return;
      }

      req.tenant = resolved.tenant;
      req.membership = resolved.membership;
      next();
    } catch (err) {
      res.status(500).json({
        error: 'TENANCY_LOOKUP_FAILED',
        message: err instanceof Error ? err.message : 'Failed to resolve tenant membership',
      });
    }
  };
}
