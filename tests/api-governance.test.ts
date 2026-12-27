import http from 'node:http';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app';
import { computeWebhookSignature, generateTotpCode } from '../src/server/core/totp';
import type { Membership } from '../src/shared/types';
import { MemoryDb } from './memoryDb';

async function reqJson(
  server: http.Server,
  method: string,
  path: string,
  opts: { token?: string; headers?: Record<string, string>; body?: unknown } = {}
) {
  const addr = server.address() as { port: number };
  const url = `http://127.0.0.1:${addr.port}${path}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.headers || {}),
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(url, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, json };
}

describe('Clean Architecture API RBAC, MFA Gate, Tenant Isolation, Playbooks, Imports & Webhooks', () => {
  it('enforces 403 for non-RGM roles, MFA requirement, tenant isolation, playbooks, and signed webhooks', async () => {
    const db = new MemoryDb();
    const app = createApiApp({
      db,
      verifyIdToken: async (token) => {
        if (token === 'token-rgm') return { uid: 'uid-rgm', email: 'rgm@hotel.com', name: 'Regional GM' };
        if (token === 'token-sales') return { uid: 'uid-sales', email: 'sales@hotel.com', name: 'Sales Mgr' };
        if (token === 'token-hotel-gm') return { uid: 'uid-hgm', email: 'hgm@hotel.com', name: 'Hotel GM' };
        if (token === 'token-marketing') return { uid: 'uid-mkt', email: 'mkt@hotel.com', name: 'Marketing' };
        if (token === 'token-other-tenant') return { uid: 'uid-other', email: 'other@other.com', name: 'Outsider' };
        throw new Error('Bad token');
      },
    });

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const boot = await reqJson(server, 'POST', '/api/v1/tenancy/bootstrap', { token: 'token-rgm', body: {} });
      expect(boot.status).toBe(201);
      const tenantId = boot.json.tenant.id as string;

      for (const [uid, role] of [
        ['uid-sales', 'SALES_MANAGER'],
        ['uid-hgm', 'HOTEL_GM'],
        ['uid-mkt', 'MARKETING_USER'],
      ] as const) {
        const mem: Membership = {
          id: `${tenantId}_${uid}`,
          tenantId,
          uid,
          displayName: role,
          role,
          propertyIds: [],
          mfaEnrolled: false,
          ownerUid: 'uid-rgm',
          memberUids: ['uid-rgm', uid],
          updatedAt: new Date().toISOString(),
        };
        await db.collection<Membership>('memberships').doc(mem.id).set(mem);
      }

      await reqJson(server, 'POST', '/api/v1/tenancy/bootstrap', { token: 'token-other-tenant', body: {} });

      // Cross-tenant isolation check -> 403 TENANT_ACCESS_DENIED
      const crossTenant = await reqJson(server, 'GET', '/api/v1/reports/rgm-command-center?currency=USD', {
        token: 'token-other-tenant',
        headers: { 'x-tenant-id': tenantId },
      });
      expect(crossTenant.status).toBe(403);
      expect(crossTenant.json.error).toBe('TENANT_ACCESS_DENIED');

      // Hidden API contract gate: unauthenticated -> 401, non-RGM -> 403, REGIONAL_GM -> 200
      const unauthSpec = await reqJson(server, 'GET', '/api/v1/openapi.json');
      expect(unauthSpec.status).toBe(401);
      expect(unauthSpec.json.error).toBe('UNAUTHENTICATED');

      const salesSpec = await reqJson(server, 'GET', '/api/v1/openapi.json', {
        token: 'token-sales',
        headers: { 'x-tenant-id': tenantId },
      });
      expect(salesSpec.status).toBe(403);
      expect(salesSpec.json.error).toBe('FORBIDDEN_ROLE');

      const rgmSpec = await reqJson(server, 'GET', '/api/v1/openapi.json', {
        token: 'token-rgm',
        headers: { 'x-tenant-id': tenantId },
      });
      expect(rgmSpec.status).toBe(200);
      expect(rgmSpec.json.openapi).toBe('3.1.0');

      const ws = await reqJson(server, 'GET', '/api/v1/workspace', { token: 'token-rgm' });
      expect(ws.status).toBe(200);
      const reqId = ws.json.restrictionRequests[0].id as string;
      const conflictId = ws.json.conflicts[0].id as string;
      const propertyId = ws.json.properties[0].id as string;
      const playbookLeisure = ws.json.playbooks.find((p: { playbookKey: string }) => p.playbookKey === 'GULF_EU_LEISURE');
      const playbookLongStay = ws.json.playbooks.find((p: { playbookKey: string }) => p.playbookKey === 'LONG_STAY');
      const playbookWeddings = ws.json.playbooks.find((p: { playbookKey: string }) => p.playbookKey === 'WEDDINGS_SOCIAL');

      // All non-RGM roles MUST receive 403 Forbidden
      for (const token of ['token-sales', 'token-hotel-gm', 'token-marketing']) {
        const resDec = await reqJson(server, 'POST', `/api/v1/channel-restrictions/${reqId}/decision`, {
          token,
          headers: { 'x-tenant-id': tenantId },
          body: { decision: 'APPROVED', decisionNote: 'Attempt bypass', totpCode: '123456' },
        });
        expect(resDec.status).toBe(403);
        expect(resDec.json.error).toBe('ROLE_FORBIDDEN_RGM_ONLY');

        const resOvr = await reqJson(server, 'POST', `/api/v1/conflicts/${conflictId}/override`, {
          token,
          headers: { 'x-tenant-id': tenantId },
          body: { decision: 'APPROVED_OVERRIDE', reasonNote: 'Attempt override', totpCode: '123456' },
        });
        expect(resOvr.status).toBe(403);
        expect(resOvr.json.error).toBe('ROLE_FORBIDDEN_RGM_ONLY');
      }

      // REGIONAL_GM without MFA receives 403
      const rgmNoMfa = await reqJson(server, 'POST', `/api/v1/channel-restrictions/${reqId}/decision`, {
        token: 'token-rgm',
        body: { decision: 'APPROVED', decisionNote: 'Approve channel cap', totpCode: '123456' },
      });
      expect(rgmNoMfa.status).toBe(403);
      expect(rgmNoMfa.json.error).toBe('MFA_ENROLLMENT_REQUIRED');

      // Enroll & verify TOTP MFA, then approve restriction + override conflict
      const enroll = await reqJson(server, 'POST', '/api/v1/mfa/enroll', { token: 'token-rgm', body: {} });
      expect(enroll.status).toBe(200);
      const validCode = generateTotpCode(enroll.json.secretBase32);
      const verifyMfa = await reqJson(server, 'POST', '/api/v1/mfa/verify', {
        token: 'token-rgm',
        body: { code: validCode },
      });
      expect(verifyMfa.status).toBe(200);

      const rgmApprove = await reqJson(server, 'POST', `/api/v1/channel-restrictions/${reqId}/decision`, {
        token: 'token-rgm',
        body: { decision: 'APPROVED', decisionNote: 'Peak protection verified', totpCode: validCode },
      });
      expect(rgmApprove.status).toBe(200);
      expect(rgmApprove.json.status).toBe('APPROVED');
      expect(rgmApprove.json.mfaVerified).toBe(true);

      const rgmOverride = await reqJson(server, 'POST', `/api/v1/conflicts/${conflictId}/override`, {
        token: 'token-rgm',
        body: { decision: 'APPROVED_OVERRIDE', reasonNote: 'Strategic corporate anchor', totpCode: validCode },
      });
      expect(rgmOverride.status).toBe(200);
      expect(rgmOverride.json.status).toBe('APPROVED_OVERRIDE');

      // Playbook guardrails & idempotency
      const pbLeisure = await reqJson(server, 'POST', `/api/v1/workflows/playbooks/${playbookLeisure.id}/launch`, {
        token: 'token-rgm',
        body: { propertyId, idempotencyKey: 'idem-1', payload: { projectedAcqCostBps: 2500 } },
      });
      expect(pbLeisure.json.run.state).toBe('PAUSED_GUARDRAIL');

      const pbDup = await reqJson(server, 'POST', `/api/v1/workflows/playbooks/${playbookLeisure.id}/launch`, {
        token: 'token-rgm',
        body: { propertyId, idempotencyKey: 'idem-1', payload: {} },
      });
      expect(pbDup.json.deduplicated).toBe(true);

      const pbLong = await reqJson(server, 'POST', `/api/v1/workflows/playbooks/${playbookLongStay.id}/launch`, {
        token: 'token-rgm',
        body: { propertyId, idempotencyKey: 'idem-long', payload: { minStay: 7 } },
      });
      expect(pbLong.json.run.state).toBe('PAUSED_GUARDRAIL');

      const pbWedding = await reqJson(server, 'POST', `/api/v1/workflows/playbooks/${playbookWeddings.id}/launch`, {
        token: 'token-rgm',
        body: { propertyId, idempotencyKey: 'idem-wed', payload: { fbSpendMinor: 100_000 } },
      });
      expect(pbWedding.json.run.state).toBe('PAUSED_GUARDRAIL');

      // Allotment cutoff auto-release sweep
      const sweep = await reqJson(server, 'POST', '/api/v1/workflows/cutoff-sweep', {
        token: 'token-rgm',
        body: {},
      });
      expect(sweep.status).toBe(200);
      expect(sweep.json.releasedPlans).toContain('B2B-GULF-ALLOT');

      // CSV Import acceptance + quarantine
      const imp = await reqJson(server, 'POST', '/api/v1/imports/leads', {
        token: 'token-rgm',
        body: {
          propertyId,
          fileName: 'test_leads.csv',
          idempotencyKey: 'imp-1',
          csvContent:
            'accountName,commercialIdOrDomain,currency,proposedRate,requestedNights,requestedRooms\nValid Co,valid.eg,EGP,7200.00,3,10\nBad Cur,bad.eg,GBP,100.00,2,1',
        },
      });
      expect(imp.status).toBe(200);
      expect(imp.json.batch.acceptedRows).toBe(1);
      expect(imp.json.batch.quarantinedRows).toBe(1);
      expect(imp.json.quarantinedRows[0].reasonCode).toBe('INVALID_CURRENCY');

      // HMAC webhook signature + replay guard
      const whPayload = { tenantId, propertyId, accountName: 'Gulf Partner', commercialIdOrDomain: 'gulf.ae' };
      const signed = await reqJson(server, 'POST', '/api/v1/webhooks/test-sign', {
        token: 'token-rgm',
        body: whPayload,
      });
      expect(signed.status).toBe(200);

      const badSig = await reqJson(server, 'POST', '/api/v1/webhooks/inbound/whatsapp_business', {
        headers: {
          'x-rgm-tenant-id': tenantId,
          'x-rgm-timestamp': signed.json.timestamp,
          'x-rgm-nonce': signed.json.nonce,
          'x-rgm-signature': '0'.repeat(64),
        },
        body: whPayload,
      });
      expect(badSig.status).toBe(401);

      const validWh = await reqJson(server, 'POST', '/api/v1/webhooks/inbound/whatsapp_business', {
        headers: {
          'x-rgm-tenant-id': tenantId,
          'x-rgm-timestamp': signed.json.timestamp,
          'x-rgm-nonce': signed.json.nonce,
          'x-rgm-signature': computeWebhookSignature(
            (await db.collection<{ secretHex: string }>('webhook_secrets').doc(tenantId).get()).data()!.secretHex,
            signed.json.timestamp,
            JSON.stringify(whPayload)
          ),
        },
        body: whPayload,
      });
      expect(validWh.status).toBe(200);

      const replayWh = await reqJson(server, 'POST', '/api/v1/webhooks/inbound/whatsapp_business', {
        headers: {
          'x-rgm-tenant-id': tenantId,
          'x-rgm-timestamp': signed.json.timestamp,
          'x-rgm-nonce': signed.json.nonce,
          'x-rgm-signature': signed.json.signature,
        },
        body: whPayload,
      });
      expect(replayWh.status).toBe(409);
      expect(replayWh.json.error).toBe('REPLAY_DETECTED');

      // Command center report in USD
      const report = await reqJson(server, 'GET', '/api/v1/reports/rgm-command-center?currency=USD', {
        token: 'token-rgm',
      });
      expect(report.status).toBe(200);
      expect(report.json.properties.length).toBe(3);
    } finally {
      server.close();
    }
  });
});
