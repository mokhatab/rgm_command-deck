'use client';

import { ShieldCheck, KeyRound, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '@/lib/apiClient';
import type { LocaleCode } from '@/shared/types';

interface EnrollMfaDialogProps {
  open: boolean;
  tenantId: string;
  locale: LocaleCode;
  onClose: () => void;
  onVerified: () => void;
}

export function EnrollMfaDialog({
  open,
  tenantId,
  locale,
  onClose,
  onVerified,
}: EnrollMfaDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [secretBase32, setSecretBase32] = useState('');
  const [otpauthUri, setOtpauthUri] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
      setError(null);
      setCode('');
      setBusy(true);
      apiRequest<{ secretBase32: string; otpauthUri: string }>('/api/v1/mfa/enroll', {
        method: 'POST',
        tenantId,
        body: {},
      })
        .then((res) => {
          setSecretBase32(res.secretBase32);
          setOtpauthUri(res.otpauthUri);
        })
        .catch((err) => setError(err instanceof Error ? err.message : String(err)))
        .finally(() => setBusy(false));
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open, tenantId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/v1/mfa/verify', {
        method: 'POST',
        tenantId,
        body: { code: code.trim() },
      });
      onVerified();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="enroll-mfa-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-ledger)] pb-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]">
              <KeyRound className="h-5 w-5" />
            </span>
            <div>
              <h1 id="enroll-mfa-title" className="text-lg font-semibold">
                {locale === 'ar'
                  ? 'إعداد المصادقة الثنائية للمدير الإقليمي (TOTP)'
                  : 'Enroll REGIONAL_GM TOTP Authenticator'}
              </h1>
              <p className="text-xs text-[var(--ink-muted)]">
                {locale === 'ar'
                  ? 'مطلوب لاعتماد أو رفض تقييد القنوات وتجاوز النزاعات'
                  : 'Required for channel-restriction and override governance'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={locale === 'ar' ? 'إغلاق' : 'Close'}
            className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {secretBase32 ? (
            <div className="rounded-lg border border-[var(--border-ledger)] bg-[var(--bg-subtle)] p-3.5 text-sm">
              <div className="font-medium text-[var(--ink-primary)]">
                {locale === 'ar'
                  ? '١. أضف المفتاح التالي في تطبيق المصادقة (Google Authenticator / 1Password):'
                  : '1. Add this setup key to your Authenticator App (Google Authenticator / 1Password):'}
              </div>
              <div className="mt-2 select-all break-all rounded border border-[var(--border-ledger)] bg-white px-3 py-2 font-mono-num text-sm font-semibold tracking-wider">
                {secretBase32}
              </div>
              <details className="mt-2 text-xs text-[var(--ink-muted)]">
                <summary className="cursor-pointer font-medium">
                  {locale === 'ar' ? 'عرض رابط otpauth://' : 'Show otpauth:// provisioning URI'}
                </summary>
                <p className="mt-1 select-all break-all font-mono-num text-[11px]">{otpauthUri}</p>
              </details>
            </div>
          ) : null}

          <div>
            <label htmlFor="mfa-verify-code" className="block text-sm font-medium">
              {locale === 'ar' ? '٢. أدخل الرمز المكون من ٦ أرقام' : '2. Enter 6-digit TOTP code'}
            </label>
            <input
              id="mfa-verify-code"
              name="totpCode"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              required
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="123456"
              className="mt-1.5 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2.5 font-mono-num text-base tracking-widest"
            />
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-[var(--accent-crimson-soft)] px-3 py-2 text-sm text-[var(--accent-crimson)]"
            >
              {error}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--border-strong)] bg-white px-4 py-2 text-sm font-medium hover:bg-[var(--bg-subtle)]"
            >
              {locale === 'ar' ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={busy || !secretBase32}
              className="rounded-lg bg-[var(--ink-primary)] px-4 py-2 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
            >
              {busy
                ? locale === 'ar'
                  ? 'جارٍ التحقق…'
                  : 'Verifying…'
                : locale === 'ar'
                  ? 'توثيق وتفعيل MFA'
                  : 'Verify & Enable MFA'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}

interface RgmMfaDecisionDialogProps {
  open: boolean;
  locale: LocaleCode;
  title: string;
  subtitle: string;
  decisionLabel: string;
  isApprove: boolean;
  defaultExpiryIso?: string;
  onClose: () => void;
  onSubmit: (payload: { note: string; totpCode: string; expiresAt?: string }) => Promise<void>;
}

export function RgmMfaDecisionDialog({
  open,
  locale,
  title,
  subtitle,
  decisionLabel,
  isApprove,
  defaultExpiryIso,
  onClose,
  onSubmit,
}: RgmMfaDecisionDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [expiresAt, setExpiresAt] = useState(
    defaultExpiryIso ? defaultExpiryIso.slice(0, 16) : new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 16)
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
      setNote('');
      setTotpCode('');
      setError(null);
      if (defaultExpiryIso) setExpiresAt(defaultExpiryIso.slice(0, 16));
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open, defaultExpiryIso]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        note: note.trim(),
        totpCode: totpCode.trim(),
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="rgm-mfa-decision-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-ledger)] pb-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h1 id="rgm-mfa-decision-title" className="text-lg font-semibold">
                {title}
              </h1>
              <p className="text-xs text-[var(--ink-muted)]">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={locale === 'ar' ? 'إغلاق' : 'Close'}
            className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label htmlFor="rgm-decision-note" className="block text-sm font-medium">
              {locale === 'ar' ? 'مبرر القرار الإلزامي (يسجل في التدقيق)' : 'Mandatory Governance Reason (Audit Logged)'}
            </label>
            <textarea
              id="rgm-decision-note"
              required
              minLength={5}
              autoFocus
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                locale === 'ar'
                  ? 'اشرح الأثر التجاري على صافي المساهمة…'
                  : 'Document commercial justification and net contribution rationale…'
              }
              className="mt-1.5 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
            />
          </div>

          {defaultExpiryIso ? (
            <div>
              <label htmlFor="rgm-decision-expiry" className="block text-sm font-medium">
                {locale === 'ar' ? 'تاريخ الانتهاء التلقائي' : 'Auto-Expiry Timestamp'}
              </label>
              <input
                id="rgm-decision-expiry"
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-sm"
              />
            </div>
          ) : null}

          <div>
            <label htmlFor="rgm-decision-totp" className="block text-sm font-medium">
              {locale === 'ar' ? 'رمز المصادقة الثنائية TOTP (٦ أرقام)' : 'REGIONAL_GM TOTP MFA Code (6 digits)'}
            </label>
            <input
              id="rgm-decision-totp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              required
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="000000"
              className="mt-1.5 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-2 font-mono-num text-base tracking-widest"
            />
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-[var(--accent-crimson-soft)] px-3 py-2 text-sm text-[var(--accent-crimson)]"
            >
              {error}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--border-strong)] bg-white px-4 py-2 text-sm font-medium hover:bg-[var(--bg-subtle)]"
            >
              {locale === 'ar' ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={busy}
              className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${
                isApprove ? 'bg-[var(--accent-emerald)]' : 'bg-[var(--accent-crimson)]'
              }`}
            >
              {busy ? (locale === 'ar' ? 'جارٍ التنفيذ…' : 'Executing…') : decisionLabel}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
