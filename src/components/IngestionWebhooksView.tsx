'use client';

import { FileSpreadsheet, Send, ShieldCheck, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getMessages } from '@/shared/i18n';
import type {
  ImportBatch,
  ImportQuarantineRow,
  ImportType,
  LeadAccount,
  LocaleCode,
  Property,
} from '@/shared/types';

interface IngestionWebhooksViewProps {
  locale: LocaleCode;
  tenantId: string;
  properties: Property[];
  importBatches: ImportBatch[];
  quarantineRows: ImportQuarantineRow[];
  leads: LeadAccount[];
  onImportBatch: (
    type: ImportType,
    body: { propertyId: string; fileName: string; csvContent?: string; xlsxBase64?: string; idempotencyKey: string }
  ) => Promise<void>;
  onResolveQuarantine: (rowId: string, status: 'REPROCESSED' | 'DISMISSED') => Promise<void>;
  onTestSignWebhook: (payload: Record<string, unknown>) => Promise<{
    tenantId: string;
    timestamp: string;
    nonce: string;
    signature: string;
    rawBody: string;
  }>;
  onRefresh: () => Promise<void>;
}

const SAMPLE_CSVS: Record<ImportType, string> = {
  leads: [
    'accountName,commercialIdOrDomain,marketSegment,currency,proposedRate,requestedNights,requestedRooms',
    'Cairo Tech Holdings,cairotech.eg,EGYPT_CORP_MICE,EGP,7100.00,3,20',
    'Bad Currency Lead,badcur.com,GULF_EU_LEISURE,GBP,200.00,4,2',
    'Missing Domain Lead,,EGYPT_CORP_MICE,EGP,6500.00,2,5',
  ].join('\n'),
  rate_sheets: [
    'code,nameEn,currency,barReference,proposedRate,validFrom,validTo,allotmentCap,minStay,nonPublicFlag,cutoffReleaseDays',
    'B2B-SUMMER-NET,Gulf Summer Net,USD,215.00,180.00,2026-06-01,2026-09-30,20,3,true,7',
    'BAD-FENCE-PLAN,Broken Plan,USD,215.00,150.00,2026-06-01,2026-09-30,0,0,false,0',
  ].join('\n'),
  bookings: [
    'bookingRef,channel,currency,roomRevenue,nights',
    'BK-1001,DIRECT_WEB,EGP,28500.00,3',
    'BK-1002,OTA,EGP,-500.00,1',
  ].join('\n'),
  pnl: ['department,currency,netRevenue', 'Rooms,EGP,1840000.00', 'Banquet,EGP,620000.00'].join('\n'),
};

export function IngestionWebhooksView({
  locale,
  tenantId,
  properties,
  importBatches,
  quarantineRows,
  leads,
  onImportBatch,
  onResolveQuarantine,
  onTestSignWebhook,
  onRefresh,
}: IngestionWebhooksViewProps) {
  const t = getMessages(locale);
  const [propertyId, setPropertyId] = useState(properties[0]?.id || '');
  const [importType, setImportType] = useState<ImportType>('leads');
  const [csvText, setCsvText] = useState(SAMPLE_CSVS.leads);
  const [fileName, setFileName] = useState('leads_batch.csv');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [whSource, setWhSource] = useState('whatsapp_business');
  const [whAccountName, setWhAccountName] = useState('Riyadh Royal Events');
  const [whDomain, setWhDomain] = useState('riyadh-events.sa');
  const [whSegment, setWhSegment] = useState('GULF_EU_LEISURE');
  const [tamperSig, setTamperSig] = useState(false);
  const [lastSigInfo, setLastSigInfo] = useState<{
    nonce: string;
    timestamp: string;
    signature: string;
    responseText: string;
    ok: boolean;
  } | null>(null);

  useEffect(() => {
    const first = properties[0];
    if (first && !properties.some((p) => p.id === propertyId)) {
      setPropertyId(first.id);
    }
  }, [properties, propertyId]);

  const targetPropId = propertyId || properties[0]?.id || '';

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !targetPropId) return;
    setFileName(file.name);
    if (file.name.endsWith('.xlsx') || file.name.endsWith('.xls')) {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      setBusy(true);
      try {
        await onImportBatch(importType, {
          propertyId: targetPropId,
          fileName: file.name,
          xlsxBase64: btoa(bin),
          idempotencyKey: `xlsx_${file.name}_${file.size}_${Date.now()}`,
        });
        setStatusMsg(`Imported Excel file ${file.name}`);
      } finally {
        setBusy(false);
      }
    } else {
      setCsvText(await file.text());
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetPropId) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await onImportBatch(importType, {
        propertyId: targetPropId,
        fileName,
        csvContent: csvText,
        idempotencyKey: `csv_${importType}_${Date.now()}`,
      });
      setStatusMsg(
        locale === 'ar'
          ? 'تمت معالجة الدفعة وتحديث تقرير الحجر.'
          : 'Batch processed with validation and quarantine counts updated.'
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const sendSignedWebhook = async (replayPrevious = false) => {
    if (!targetPropId) return;
    setBusy(true);
    try {
      const payload = {
        tenantId,
        propertyId: targetPropId,
        accountName: whAccountName,
        commercialIdOrDomain: whDomain,
        marketSegment: whSegment,
        currency: 'EGP',
        proposedRate: '6900.00',
        requestedRooms: 8,
        requestedNights: 4,
      };
      const signed =
        replayPrevious && lastSigInfo
          ? {
              tenantId,
              timestamp: lastSigInfo.timestamp,
              nonce: lastSigInfo.nonce,
              signature: lastSigInfo.signature,
              rawBody: JSON.stringify(payload),
            }
          : await onTestSignWebhook(payload);

      const usedSig = tamperSig ? '0'.repeat(64) : signed.signature;
      const res = await fetch(`/api/v1/webhooks/inbound/${encodeURIComponent(whSource)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-rgm-tenant-id': signed.tenantId,
          'x-rgm-timestamp': signed.timestamp,
          'x-rgm-nonce': signed.nonce,
          'x-rgm-signature': usedSig,
        },
        body: signed.rawBody,
      });
      const json = (await res.json()) as { dedupeStatus?: string; message?: string; error?: string };
      const summary = res.ok
        ? locale === 'ar'
          ? `تم التحقق بنجاح • حالة الدمج: ${json.dedupeStatus || 'ACCEPTED'}`
          : `Verified & ingested • Dedupe state: ${json.dedupeStatus || 'ACCEPTED'}`
        : locale === 'ar'
          ? `تم الرفض الأمني: ${json.message || json.error || 'طلب غير مصرح به'}`
          : `Security gate rejected request: ${json.message || json.error || 'Verification failed'}`;
      setLastSigInfo({
        nonce: signed.nonce,
        timestamp: signed.timestamp,
        signature: signed.signature,
        responseText: summary,
        ok: res.ok,
      });
      if (res.ok) await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-ledger)] pb-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]">
              <FileSpreadsheet className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-[var(--ink-primary)]">{t.importsTitle}</h1>
              <p className="text-xs text-[var(--ink-muted)]">{t.importsSubtitle}</p>
            </div>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-xs font-semibold hover:bg-[var(--bg-subtle)]">
            <Upload className="h-3.5 w-3.5" />
            {t.uploadCsvExcel}
            <input type="file" accept=".csv,.xlsx,.xls" onChange={handleFileUpload} className="sr-only" />
          </label>
        </div>

        <form onSubmit={handleImportSubmit} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="imp-prop" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.activeProperty}
              </label>
              <select
                id="imp-prop"
                value={targetPropId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
              >
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {locale === 'ar' ? p.nameAr : p.nameEn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="imp-type" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.importStreamType}
              </label>
              <select
                id="imp-type"
                value={importType}
                onChange={(e) => {
                  const nextType = e.target.value as ImportType;
                  setImportType(nextType);
                  setCsvText(SAMPLE_CSVS[nextType]);
                  setFileName(`${nextType}_sample.csv`);
                }}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
              >
                <option value="leads">leads</option>
                <option value="rate_sheets">rate_sheets</option>
                <option value="bookings">bookings</option>
                <option value="pnl">pnl</option>
              </select>
            </div>

            <div>
              <label htmlFor="imp-fname" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.batchFileName}
              </label>
              <input
                id="imp-fname"
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="imp-csv" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.csvPayloadLabel}
            </label>
            <textarea
              id="imp-csv"
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 font-mono-num text-xs"
            />
          </div>

          {statusMsg ? (
            <div role="status" className="rounded-lg bg-[var(--accent-emerald-soft)] px-3 py-2 text-xs text-[var(--accent-emerald)]">
              {statusMsg}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={busy || !targetPropId}
            className="rounded-lg bg-[var(--ink-primary)] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
          >
            {busy ? '…' : t.runImportBtn}
          </button>
        </form>

        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--ink-primary)]">{t.processedBatchesTitle}</h2>
            <div className="mt-2 space-y-2">
              {importBatches.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-semibold">{b.fileName}</div>
                    <div className="font-mono-num text-[var(--ink-muted)]">{b.importType}</div>
                  </div>
                  <div className="flex gap-2 font-mono-num">
                    <span className="rounded bg-[var(--accent-emerald-soft)] px-2 py-0.5 text-[var(--accent-emerald)]">
                      {b.acceptedRows} accepted
                    </span>
                    <span className="rounded bg-[var(--accent-crimson-soft)] px-2 py-0.5 text-[var(--accent-crimson)]">
                      {b.quarantinedRows} quarantined
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h2 className="text-sm font-bold text-[var(--ink-primary)]">{t.quarantineRowsTitle}</h2>
            <div className="mt-2 space-y-2">
              {quarantineRows.map((q) => (
                <div key={q.id} className="rounded-lg border border-red-200 bg-[var(--accent-crimson-soft)] p-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono-num font-bold text-[var(--accent-crimson)]">
                      Row #{q.rowNumber} • {q.reasonCode}
                    </span>
                    <span className="rounded bg-white px-2 py-0.5 font-mono-num">{q.resolutionStatus}</span>
                  </div>
                  <div className="mt-1 text-[var(--ink-secondary)]">{q.reasonDetail}</div>
                  {q.resolutionStatus === 'QUARANTINED' ? (
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() => onResolveQuarantine(q.id, 'REPROCESSED')}
                        className="rounded border border-[var(--border-strong)] bg-white px-2.5 py-1 font-semibold text-[var(--ink-primary)]"
                      >
                        {t.markReprocessed}
                      </button>
                      <button
                        type="button"
                        onClick={() => onResolveQuarantine(q.id, 'DISMISSED')}
                        className="rounded border border-[var(--border-ledger)] bg-white px-2.5 py-1 text-[var(--ink-muted)]"
                      >
                        {t.dismissRow}
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-ledger)] pb-4">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-[var(--ink-primary)]">{t.webhookTitle}</h2>
            <p className="text-xs text-[var(--ink-muted)]">{t.webhookSubtitle}</p>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor="wh-src" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.webhookSource}
            </label>
            <select
              id="wh-src"
              value={whSource}
              onChange={(e) => setWhSource(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
            >
              <option value="whatsapp_business">whatsapp_business</option>
              <option value="website_form">website_form</option>
              <option value="ad_lead">ad_lead</option>
            </select>
          </div>
          <div>
            <label htmlFor="wh-name" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.webhookAccountName}
            </label>
            <input
              id="wh-name"
              type="text"
              value={whAccountName}
              onChange={(e) => setWhAccountName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="wh-dom" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.webhookDomain}
            </label>
            <input
              id="wh-dom"
              type="text"
              value={whDomain}
              onChange={(e) => setWhDomain(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
            />
          </div>
          <div>
            <label htmlFor="wh-seg" className="block text-xs font-semibold text-[var(--ink-secondary)]">
              {t.webhookSegment}
            </label>
            <select
              id="wh-seg"
              value={whSegment}
              onChange={(e) => setWhSegment(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
            >
              <option value="GULF_EU_LEISURE">GULF_EU_LEISURE</option>
              <option value="EGYPT_CORP_MICE">EGYPT_CORP_MICE</option>
              <option value="WEDDINGS_SOCIAL">WEDDINGS_SOCIAL</option>
            </select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={tamperSig}
              onChange={(e) => setTamperSig(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent-crimson)]"
            />
            {t.tamperSigLabel}
          </label>
          <button
            type="button"
            disabled={busy || !targetPropId}
            onClick={() => sendSignedWebhook(false)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ink-primary)] px-3.5 py-2 text-xs font-semibold text-white"
          >
            <Send className="h-3.5 w-3.5" />
            {t.sendSignedWebhook}
          </button>
          {lastSigInfo ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => sendSignedWebhook(true)}
              className="rounded-lg border border-[var(--border-strong)] bg-white px-3.5 py-2 text-xs font-semibold"
            >
              {t.replaySameNonce}
            </button>
          ) : null}
        </div>

        {lastSigInfo ? (
          <div
            role="status"
            className={`mt-4 rounded-lg border p-3 font-mono-num text-xs ${
              lastSigInfo.ok
                ? 'border-emerald-200 bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                : 'border-red-200 bg-[var(--accent-crimson-soft)] text-[var(--accent-crimson)]'
            }`}
          >
            {lastSigInfo.responseText}
          </div>
        ) : null}

        <div className="mt-5">
          <h3 className="text-sm font-bold text-[var(--ink-primary)]">{t.ingestedLeadsTitle}</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {leads.slice(0, 6).map((l) => (
              <div key={l.id} className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-canvas)] p-3 text-xs">
                <div className="flex justify-between font-semibold">
                  <span>{l.accountName}</span>
                  <span className="font-mono-num text-[var(--accent-brass)]">{l.dedupeStatus}</span>
                </div>
                <div className="mt-1 font-mono-num text-[var(--ink-muted)]">
                  {l.commercialIdOrDomain} • {l.source}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
