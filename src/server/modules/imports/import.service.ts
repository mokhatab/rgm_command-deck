import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import { parseMajorStringToMinor } from '../../../shared/money';
import type {
  CurrencyCode,
  ImportBatch,
  ImportQuarantineRow,
  ImportType,
  LeadAccount,
  Pipeline,
  Property,
  RatePlan,
  RoleCode,
  Tenant,
} from '../../../shared/types';
import type { DbAdapter } from '../../core/dbTypes';
import { ApiError } from '../../core/httpUtils';
import { computeWebhookSignature, verifyWebhookSignature } from '../../core/totp';
import { appendAuditLog } from '../audit/audit.service';
import type { WebhookSecretDoc } from '../tenancy/tenancy.service';

const VALID_CURRENCIES: Set<string> = new Set(['EGP', 'USD', 'EUR']);

interface WebhookReceiptDoc {
  id: string;
  tenantId: string;
  source: string;
  nonce: string;
  receivedAt: string;
}

export interface ImportRequestInput {
  tenantId: string;
  propertyId: string;
  importType: ImportType;
  idempotencyKey: string;
  fileName: string;
  csvContent?: string;
  xlsxBase64?: string;
  actorUid: string;
  actorRole: RoleCode;
  ownerUid: string;
  memberUids: string[];
}

export function parseTabularInput(csvContent?: string, xlsxBase64?: string): Array<Record<string, unknown>> {
  let wb: XLSX.WorkBook;
  if (xlsxBase64 && xlsxBase64.trim()) {
    wb = XLSX.read(Buffer.from(xlsxBase64.trim(), 'base64'), { type: 'buffer' });
  } else if (csvContent && csvContent.trim()) {
    wb = XLSX.read(csvContent, { type: 'string' });
  } else {
    throw new ApiError(400, 'IMPORT_FAILED', 'Provide csvContent or xlsxBase64 payload');
  }
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return [];
  const sheet = wb.Sheets[sheetName];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
}

export async function processImportBatch(db: DbAdapter, input: ImportRequestInput) {
  const existingBatches = await db
    .collection<ImportBatch>('import_batches')
    .where('tenantId', '==', input.tenantId)
    .limit(100)
    .get();
  const existing = existingBatches.docs
    .map((d) => d.data()!)
    .find((b) => b.idempotencyKey === input.idempotencyKey);

  if (existing) {
    const qSnap = await db
      .collection<ImportQuarantineRow>('import_quarantine_rows')
      .where('batchId', '==', existing.id)
      .limit(100)
      .get();
    return { batch: existing, quarantinedRows: qSnap.docs.map((d) => d.data()!), deduplicated: true };
  }

  const propDoc = await db.collection<Property>('properties').doc(input.propertyId).get();
  if (!propDoc.exists || !propDoc.data() || propDoc.data()!.tenantId !== input.tenantId) {
    throw new ApiError(404, 'PROPERTY_NOT_FOUND');
  }

  const rows = parseTabularInput(input.csvContent, input.xlsxBase64);
  const now = new Date().toISOString();
  const batchId = `imp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  const existingLeadsSnap = await db
    .collection<LeadAccount>('leads_accounts')
    .where('tenantId', '==', input.tenantId)
    .limit(200)
    .get();
  const seenDomains = new Set(existingLeadsSnap.docs.map((d) => d.data()?.commercialIdOrDomain?.toLowerCase()));

  const pipelinesSnap = await db
    .collection<Pipeline>('pipelines')
    .where('propertyId', '==', input.propertyId)
    .limit(50)
    .get();
  const defaultPipelineId = pipelinesSnap.docs[0]?.data()?.id || `${input.tenantId}_pip_default`;

  let acceptedRows = 0;
  const quarantinedRows: ImportQuarantineRow[] = [];

  const quarantine = async (
    rowNumber: number,
    reasonCode: string,
    reasonDetail: string,
    rawPayload: Record<string, unknown>
  ) => {
    const rowId = `${batchId}_q${rowNumber}`;
    const qRow: ImportQuarantineRow = {
      id: rowId,
      tenantId: input.tenantId,
      batchId,
      propertyId: input.propertyId,
      importType: input.importType,
      rowNumber,
      reasonCode,
      reasonDetail,
      rawPayload,
      resolutionStatus: 'QUARANTINED',
      ownerUid: input.ownerUid,
      memberUids: input.memberUids,
    };
    quarantinedRows.push(qRow);
    await db.collection<ImportQuarantineRow>('import_quarantine_rows').doc(rowId).set(qRow);
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const rowNum = i + 2;

    if (input.importType === 'leads') {
      const accountName = String(row.accountName || row.company || row.name || '').trim();
      const commercialId = String(row.commercialIdOrDomain || row.domain || row.email || '').trim();
      const currency = String(row.currency || 'EGP').trim().toUpperCase();
      const rateRaw = String(row.proposedRate || row.rate || '0').trim();
      const nights = Number(row.requestedNights || row.nights || 1);
      const rooms = Number(row.requestedRooms || row.rooms || 1);

      if (!accountName || !commercialId) {
        await quarantine(rowNum, 'MISSING_ACCOUNT_IDENTIFIER', 'accountName and commercialIdOrDomain are required', row);
        continue;
      }
      if (!VALID_CURRENCIES.has(currency)) {
        await quarantine(rowNum, 'INVALID_CURRENCY', `Unsupported currency ${currency}; expected EGP/USD/EUR`, row);
        continue;
      }

      let rateMinor = 0;
      try {
        rateMinor = parseMajorStringToMinor(rateRaw);
      } catch {
        await quarantine(rowNum, 'INVALID_MONETARY_VALUE', `Unparseable rate "${rateRaw}"`, row);
        continue;
      }
      if (rateMinor <= 0 || !Number.isFinite(nights) || nights <= 0 || !Number.isFinite(rooms) || rooms <= 0) {
        await quarantine(rowNum, 'INVALID_QUANTITY_OR_RATE', 'rate, nights, and rooms must be positive', row);
        continue;
      }

      const isDup = seenDomains.has(commercialId.toLowerCase());
      seenDomains.add(commercialId.toLowerCase());

      const leadId = `${batchId}_lead_${i}`;
      const cleanEmail = row.email ? String(row.email).trim() : '';
      const cleanPhone = row.phone ? String(row.phone).trim() : '';
      const lead: LeadAccount = {
        id: leadId,
        tenantId: input.tenantId,
        propertyId: input.propertyId,
        marketSegment: String(row.marketSegment || 'EGYPT_CORP_MICE').trim(),
        source: 'CSV_IMPORT',
        importBatchId: batchId,
        accountName,
        commercialIdOrDomain: commercialId,
        ...(cleanEmail ? { email: cleanEmail } : {}),
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        requestedNights: Math.trunc(nights),
        requestedRooms: Math.trunc(rooms),
        proposedRateMinor: rateMinor,
        currency: currency as CurrencyCode,
        dedupeStatus: isDup ? 'MERGED_DUPLICATE' : 'UNIQUE',
        slaDueAt: new Date(Date.now() + 4 * 3600_000).toISOString(),
        status: isDup ? 'DEDUPED_ACTIVE' : 'NEW_IMPORTED',
        createdAt: now,
        ownerUid: input.ownerUid,
        memberUids: input.memberUids,
      };
      await db.collection<LeadAccount>('leads_accounts').doc(leadId).set(lead);
      acceptedRows++;
    } else if (input.importType === 'rate_sheets') {
      const code = String(row.code || '').trim();
      const currency = String(row.currency || 'EGP').trim().toUpperCase();
      const validFrom = String(row.validFrom || '').trim();
      const validTo = String(row.validTo || '').trim();
      const allotmentCap = Number(row.allotmentCap || 0);
      const minStay = Number(row.minStay || 0);
      const cutoffReleaseDays = Number(row.cutoffReleaseDays || 0);
      const nonPublicFlag = String(row.nonPublicFlag ?? '').toLowerCase() === 'true' || row.nonPublicFlag === true;

      if (!code || !validFrom || !validTo || allotmentCap <= 0 || minStay <= 0 || cutoffReleaseDays <= 0) {
        await quarantine(
          rowNum,
          'MISSING_FENCE_FIELD',
          'Special rate_sheets require code, validFrom, validTo, allotmentCap > 0, minStay > 0, cutoffReleaseDays > 0',
          row
        );
        continue;
      }
      if (validFrom > validTo) {
        await quarantine(rowNum, 'INVALID_DATE_RANGE', 'validFrom must be <= validTo', row);
        continue;
      }
      if (!VALID_CURRENCIES.has(currency)) {
        await quarantine(rowNum, 'INVALID_CURRENCY', `Unsupported currency ${currency}`, row);
        continue;
      }
      let barMinor = 0;
      let proposedMinor = 0;
      try {
        barMinor = parseMajorStringToMinor(String(row.barReference || row.bar || '0'));
        proposedMinor = parseMajorStringToMinor(String(row.proposedRate || '0'));
      } catch {
        await quarantine(rowNum, 'INVALID_MONETARY_VALUE', 'Invalid barReference or proposedRate', row);
        continue;
      }
      if (barMinor <= 0 || proposedMinor <= 0) {
        await quarantine(rowNum, 'NEGATIVE_AMOUNT', 'Rates must be positive', row);
        continue;
      }

      const rpId = `${batchId}_rp_${i}`;
      const rp: RatePlan = {
        id: rpId,
        tenantId: input.tenantId,
        propertyId: input.propertyId,
        pipelineId: String(row.pipelineId || defaultPipelineId),
        code,
        nameEn: String(row.nameEn || code),
        nameAr: String(row.nameAr || code),
        currency: currency as CurrencyCode,
        barReferenceMinor: barMinor,
        proposedRateMinor: proposedMinor,
        allowedVarianceBps: Number(row.allowedVarianceBps || 2000),
        isSpecialRate: true,
        fences: {
          pipelineId: String(row.pipelineId || defaultPipelineId),
          marketSegment: String(row.marketSegment || 'B2B_TRAVEL_AGENCIES'),
          validFrom,
          validTo,
          allotmentCap: Math.trunc(allotmentCap),
          roomsSold: 0,
          minStay: Math.trunc(minStay),
          nonPublicFlag,
          cutoffReleaseDays: Math.trunc(cutoffReleaseDays),
        },
        status: 'ACTIVE',
        ownerUid: input.ownerUid,
        memberUids: input.memberUids,
      };
      await db.collection<RatePlan>('rate_plans').doc(rpId).set(rp);
      acceptedRows++;
    } else {
      const currency = String(row.currency || 'EGP').trim().toUpperCase();
      const amountRaw = String(row.roomRevenue || row.amount || row.netRevenue || '').trim();
      if (!VALID_CURRENCIES.has(currency)) {
        await quarantine(rowNum, 'INVALID_CURRENCY', `Unsupported currency ${currency}`, row);
        continue;
      }
      if (!amountRaw) {
        await quarantine(rowNum, 'MISSING_REVENUE_AMOUNT', 'roomRevenue / amount column is required', row);
        continue;
      }
      try {
        const parsedMinor = parseMajorStringToMinor(amountRaw);
        if (parsedMinor < 0) {
          await quarantine(rowNum, 'NEGATIVE_AMOUNT', 'Imported revenue amount cannot be negative', row);
          continue;
        }
        acceptedRows++;
      } catch {
        await quarantine(rowNum, 'INVALID_MONETARY_VALUE', `Unparseable amount "${amountRaw}"`, row);
      }
    }
  }

  const batch: ImportBatch = {
    id: batchId,
    tenantId: input.tenantId,
    propertyId: input.propertyId,
    importType: input.importType,
    idempotencyKey: input.idempotencyKey,
    fileName: input.fileName || `${input.importType}.csv`,
    totalRows: rows.length,
    acceptedRows,
    quarantinedRows: quarantinedRows.length,
    createdByUid: input.actorUid,
    createdAt: now,
    ownerUid: input.ownerUid,
    memberUids: input.memberUids,
  };
  await db.collection<ImportBatch>('import_batches').doc(batchId).set(batch);

  await appendAuditLog(db, {
    tenantId: input.tenantId,
    actorUid: input.actorUid,
    actorRole: input.actorRole,
    actionType: 'IMPORT_BATCH_PROCESSED',
    entityType: 'import_batch',
    entityId: batchId,
    summaryEn: `Imported ${input.importType} (${batch.fileName}): ${acceptedRows} accepted, ${quarantinedRows.length} quarantined.`,
    summaryAr: `استيراد ${input.importType} (${batch.fileName}): ${acceptedRows} مقبول، ${quarantinedRows.length} محجوز.`,
    mfaVerified: false,
    ownerUid: input.ownerUid,
    memberUids: input.memberUids,
    afterSnapshot: { acceptedRows, quarantinedRows: quarantinedRows.length },
  });

  return { batch, quarantinedRows, deduplicated: false };
}

export async function resolveQuarantineRow(
  db: DbAdapter,
  tenantId: string,
  rowId: string,
  status: 'REPROCESSED' | 'DISMISSED'
) {
  const rowDoc = await db.collection<ImportQuarantineRow>('import_quarantine_rows').doc(rowId).get();
  if (!rowDoc.exists || rowDoc.data()?.tenantId !== tenantId) {
    throw new ApiError(404, 'QUARANTINE_ROW_NOT_FOUND');
  }
  await db.collection<ImportQuarantineRow>('import_quarantine_rows').doc(rowId).update({
    resolutionStatus: status,
  });
  return { id: rowId, resolutionStatus: status };
}

export async function signWebhookTestPayload(db: DbAdapter, tenantId: string, body: unknown) {
  const secretDoc = await db.collection<WebhookSecretDoc>('webhook_secrets').doc(tenantId).get();
  if (!secretDoc.exists || !secretDoc.data()) {
    throw new ApiError(404, 'WEBHOOK_SECRET_NOT_FOUND');
  }
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = `nonce_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const rawBody = JSON.stringify(body || {});
  const signature = computeWebhookSignature(secretDoc.data()!.secretHex, timestamp, rawBody);
  return { tenantId, timestamp, nonce, signature, rawBody };
}

export async function ingestSignedWebhook(
  db: DbAdapter,
  params: {
    source: string;
    tenantId?: string;
    timestamp?: string;
    nonce?: string;
    signature?: string;
    rawBody: string;
    body: Record<string, unknown>;
  }
) {
  if (!params.tenantId || !params.timestamp || !params.nonce || !params.signature) {
    throw new ApiError(
      401,
      'MISSING_WEBHOOK_HEADERS',
      'Required headers: x-rgm-tenant-id, x-rgm-timestamp, x-rgm-nonce, x-rgm-signature'
    );
  }

  const tsNum = Number(params.timestamp);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > 300) {
    throw new ApiError(401, 'WEBHOOK_TIMESTAMP_EXPIRED', 'Webhook timestamp outside 5-minute window');
  }

  const [tenantDoc, secretDoc] = await Promise.all([
    db.collection<Tenant>('tenants').doc(params.tenantId).get(),
    db.collection<WebhookSecretDoc>('webhook_secrets').doc(params.tenantId).get(),
  ]);
  if (!tenantDoc.exists || !tenantDoc.data() || !secretDoc.exists || !secretDoc.data()) {
    throw new ApiError(401, 'UNKNOWN_TENANT_OR_SECRET');
  }

  if (!verifyWebhookSignature(secretDoc.data()!.secretHex, params.timestamp, params.rawBody, params.signature)) {
    throw new ApiError(401, 'INVALID_WEBHOOK_SIGNATURE', 'HMAC-SHA256 signature mismatch');
  }

  const receiptId = `${params.tenantId}_${params.nonce.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const existingReceipt = await db.collection<WebhookReceiptDoc>('webhook_receipts').doc(receiptId).get();
  if (existingReceipt.exists) {
    throw new ApiError(409, 'REPLAY_DETECTED', `Webhook nonce ${params.nonce} already consumed`);
  }
  await db.collection<WebhookReceiptDoc>('webhook_receipts').doc(receiptId).set({
    id: receiptId,
    tenantId: params.tenantId,
    source: params.source,
    nonce: params.nonce,
    receivedAt: new Date().toISOString(),
  });

  const tenant = tenantDoc.data()!;
  const propSnap = await db.collection<Property>('properties').where('tenantId', '==', params.tenantId).limit(10).get();
  const targetPropId =
    (typeof params.body.propertyId === 'string' && propSnap.docs.some((d) => d.id === params.body.propertyId)
      ? params.body.propertyId
      : propSnap.docs[0]?.id) || `${params.tenantId}_prop_cairo`;

  const now = new Date().toISOString();
  const leadId = `lead_wh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const domain = String(params.body.commercialIdOrDomain || params.body.email || `wh-${params.nonce}.client`).slice(0, 140);
  const cleanEmail = typeof params.body.email === 'string' ? params.body.email.trim().slice(0, 140) : '';
  const cleanPhone = typeof params.body.phone === 'string' ? params.body.phone.trim().slice(0, 40) : '';
  let proposedRateMinor: number;
  try {
    proposedRateMinor = parseMajorStringToMinor(String(params.body.proposedRate || '6800.00'));
  } catch {
    throw new ApiError(400, 'INVALID_MONETARY_VALUE', 'Webhook proposedRate must be a valid monetary number');
  }
  const lead: LeadAccount = {
    id: leadId,
    tenantId: params.tenantId,
    propertyId: targetPropId,
    marketSegment: String(params.body.marketSegment || 'EGYPT_CORP_MICE').slice(0, 60),
    source: `WEBHOOK_${params.source.toUpperCase()}`,
    accountName: String(params.body.accountName || 'Inbound Webhook Lead').slice(0, 140),
    commercialIdOrDomain: domain,
    ...(cleanEmail ? { email: cleanEmail } : {}),
    ...(cleanPhone ? { phone: cleanPhone } : {}),
    requestedNights: Math.max(1, Math.trunc(Number(params.body.requestedNights || 3))),
    requestedRooms: Math.max(1, Math.trunc(Number(params.body.requestedRooms || 5))),
    proposedRateMinor,
    currency: (['EGP', 'USD', 'EUR'].includes(String(params.body.currency)) ? params.body.currency : 'EGP') as CurrencyCode,
    dedupeStatus: 'UNIQUE',
    slaDueAt: new Date(Date.now() + 4 * 3600_000).toISOString(),
    status: 'WEBHOOK_VERIFIED',
    createdAt: now,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  };
  await db.collection<LeadAccount>('leads_accounts').doc(leadId).set(lead);

  await appendAuditLog(db, {
    tenantId: params.tenantId,
    actorUid: `webhook:${params.source}`,
    actorRole: 'WEBHOOK',
    actionType: 'INBOUND_WEBHOOK_INGESTED',
    entityType: 'lead_account',
    entityId: leadId,
    summaryEn: `Verified HMAC inbound webhook (${params.source}) for ${lead.accountName}.`,
    summaryAr: `تم التحقق من توقيع الويب هوك الوارد (${params.source}) للعميل ${lead.accountName}.`,
    mfaVerified: false,
    ownerUid: tenant.ownerUid,
    memberUids: tenant.memberUids,
  });

  return { ok: true, source: params.source, receiptId, lead };
}
