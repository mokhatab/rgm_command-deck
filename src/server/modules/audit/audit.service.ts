import crypto from 'node:crypto';
import type { AuditLog, RoleCode } from '../../../shared/types';
import type { DbAdapter } from '../../core/dbTypes';

export interface AppendAuditParams {
  tenantId: string;
  actorUid: string;
  actorRole: RoleCode | 'WEBHOOK' | 'SYSTEM';
  actionType: string;
  entityType: string;
  entityId: string;
  summaryEn: string;
  summaryAr: string;
  mfaVerified: boolean;
  ownerUid: string;
  memberUids: string[];
  beforeSnapshot?: Record<string, unknown>;
  afterSnapshot?: Record<string, unknown>;
}

export async function appendAuditLog(db: DbAdapter, params: AppendAuditParams): Promise<AuditLog> {
  const id = `aud_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const entry: AuditLog = {
    id,
    tenantId: params.tenantId,
    actorUid: params.actorUid,
    actorRole: params.actorRole,
    actionType: params.actionType,
    entityType: params.entityType,
    entityId: params.entityId,
    summaryEn: params.summaryEn,
    summaryAr: params.summaryAr,
    mfaVerified: params.mfaVerified,
    createdAt: new Date().toISOString(),
    ownerUid: params.ownerUid,
    memberUids: params.memberUids,
  };
  if (params.beforeSnapshot !== undefined) {
    entry.beforeSnapshot = params.beforeSnapshot;
  }
  if (params.afterSnapshot !== undefined) {
    entry.afterSnapshot = params.afterSnapshot;
  }
  await db.collection<AuditLog>('audit_logs').doc(id).set(entry);
  return entry;
}
