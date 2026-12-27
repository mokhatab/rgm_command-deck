import express, { type Request, type Response } from 'express';
import {
  createAuthMiddleware,
  createTenantMiddleware,
  type AuthedRequest,
  type VerifyIdTokenFn,
} from './core/authMiddleware';
import type { DbAdapter } from './core/dbTypes';
import { errorMiddleware } from './core/httpUtils';
import { createGovernanceRouter } from './modules/channel-governance/governance.routes';
import { createImportsRouter } from './modules/imports/imports.routes';
import { createMailRouter } from './modules/mail/mail.routes';
import type { MailTransportDeps } from './modules/mail/mail.service';
import { createConflictsRouter } from './modules/rates-conflicts/conflicts.routes';
import { createReportingRouter } from './modules/reporting/reporting.routes';
import { createTenancyRouter } from './modules/tenancy/tenancy.routes';
import { createWorkflowsRouter } from './modules/workflows/workflows.routes';
import { buildOpenApiSpec } from './openapi';

export function createApiApp(deps: {
  db: DbAdapter;
  verifyIdToken: VerifyIdTokenFn;
  mailTransport?: MailTransportDeps;
}) {
  const { db, verifyIdToken, mailTransport } = deps;
  const app = express();
  app.disable('x-powered-by');

  app.use(
    express.json({
      limit: '4mb',
      verify: (req, _res, buf) => {
        (req as AuthedRequest).rawBody = buf.toString('utf8');
      },
    })
  );

  const requireAuth = createAuthMiddleware(verifyIdToken);
  const requireTenant = createTenantMiddleware(db, mailTransport);

  app.get('/api/v1/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get(
    '/api/v1/openapi.json',
    requireAuth,
    requireTenant,
    (req: AuthedRequest, res: Response) => {
      if (req.membership?.role !== 'REGIONAL_GM') {
        res.status(403).json({
          error: 'FORBIDDEN_ROLE',
          message: 'REGIONAL_GM role is required to inspect the governance specification.',
        });
        return;
      }
      const proto = req.headers['x-forwarded-proto'] || req.protocol;
      const host = req.get('host') || '';
      res.json(buildOpenApiSpec(host ? `${proto}://${host}` : ''));
    }
  );

  const moduleDeps = { db, requireAuth, requireTenant, mailTransport };
  const api = express.Router();
  api.use(createTenancyRouter(moduleDeps));
  api.use(createConflictsRouter(moduleDeps));
  api.use(createGovernanceRouter(moduleDeps));
  api.use(createWorkflowsRouter(moduleDeps));
  api.use(createImportsRouter(moduleDeps));
  api.use(createReportingRouter(moduleDeps));
  api.use(createMailRouter(moduleDeps));
  api.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'NOT_FOUND' });
  });

  app.use('/api/v1', api);
  app.use('/api/v1', errorMiddleware);

  return app;
}
