import type { NextFunction, Request, Response } from 'express';
import type { Membership, Tenant } from '../../shared/types';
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

export function createTenantMiddleware(db: DbAdapter) {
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

      let membership: Membership | undefined;
      if (requestedTenantId) {
        const memDoc = await db
          .collection<Membership>('memberships')
          .doc(`${requestedTenantId}_${identity.uid}`)
          .get();
        if (memDoc.exists) {
          membership = memDoc.data();
        }
      } else {
        const snap = await db
          .collection<Membership>('memberships')
          .where('uid', '==', identity.uid)
          .limit(5)
          .get();
        membership = snap.docs[0]?.data();
      }

      if (!membership) {
        res.status(403).json({
          error: 'TENANT_ACCESS_DENIED',
          message: 'Caller does not hold an active membership for this tenant',
        });
        return;
      }

      const tenantDoc = await db.collection<Tenant>('tenants').doc(membership.tenantId).get();
      if (!tenantDoc.exists || !tenantDoc.data()) {
        res.status(404).json({ error: 'TENANT_NOT_FOUND' });
        return;
      }

      req.tenant = tenantDoc.data();
      req.membership = membership;
      next();
    } catch (err) {
      res.status(500).json({
        error: 'TENANCY_LOOKUP_FAILED',
        message: err instanceof Error ? err.message : 'Failed to resolve tenant membership',
      });
    }
  };
}
