'use client';

import { Plus, Shield } from 'lucide-react';
import { useState } from 'react';
import { getMessages } from '@/shared/i18n';
import type { LocaleCode, RoleCode, RolePackage, RolePermissions } from '@/shared/types';
import { StatusBadge } from '../ui/StatusBadge';

export const CUSTOMIZABLE_PERMISSIONS: Array<{
  key: keyof RolePermissions;
  labelEn: string;
  labelAr: string;
}> = [
  { key: 'canViewCommandCenter', labelEn: 'Command Center Telemetry', labelAr: 'لوحة القيادة والمؤشرات' },
  { key: 'canEvaluateRates', labelEn: 'Rate Simulator & Conflicts', labelAr: 'محاكي الأسعار والنزاعات' },
  { key: 'canSubmitRestrictions', labelEn: 'Submit PENDING_RGM Holds', labelAr: 'رفع طلبات تقييد القنوات' },
  { key: 'canLaunchPlaybooks', labelEn: 'Run Market Playbooks', labelAr: 'تشغيل خطط التوسع' },
  { key: 'canImportData', labelEn: 'CSV / Excel Ingestion', labelAr: 'استيراد ملفات CSV/Excel' },
  { key: 'canManageWebhooks', labelEn: 'Inbound Webhooks', labelAr: 'وحدة الويب هوك' },
  { key: 'canManageFxRates', labelEn: 'Update FX Snapshots', labelAr: 'تحديث أسعار الصرف' },
  { key: 'canManageProperties', labelEn: 'Add Hotel Properties', labelAr: 'إضافة الفنادق' },
  { key: 'canViewAuditLog', labelEn: 'View Audit Trail', labelAr: 'عرض سجل التدقيق' },
];

const PACKAGE_OVERVIEW_PERMS = CUSTOMIZABLE_PERMISSIONS.filter(
  (p) => p.key !== 'canViewCommandCenter'
);

export interface RolePackagesCardProps {
  locale: LocaleCode;
  rolePackages: RolePackage[];
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onFeedback: (banner: { kind: 'ok' | 'err'; text: string } | null) => void;
  onSaveRolePackage: (payload: {
    key: string;
    baseRole: Exclude<RoleCode, 'REGIONAL_GM'>;
    nameEn: string;
    nameAr: string;
    descriptionEn: string;
    descriptionAr: string;
    permissions: Partial<RolePermissions>;
  }) => Promise<void>;
}

export function RolePackagesCard({
  locale,
  rolePackages,
  busy,
  onBusyChange,
  onFeedback,
  onSaveRolePackage,
}: RolePackagesCardProps) {
  const t = getMessages(locale);

  const [showBuilder, setShowBuilder] = useState(false);
  const [pkgKey, setPkgKey] = useState('REVENUE_ANALYST');
  const [pkgBaseRole, setPkgBaseRole] = useState<Exclude<RoleCode, 'REGIONAL_GM'>>('SALES_MANAGER');
  const [pkgNameEn, setPkgNameEn] = useState('Revenue Analyst Package');
  const [pkgNameAr, setPkgNameAr] = useState('حزمة محلل الإيرادات');
  const [pkgDescEn, setPkgDescEn] = useState('Evaluates displacement math, runs playbooks, and audits metrics.');
  const [pkgDescAr, setPkgDescAr] = useState('تقييم الإزاحة وتشغيل الخطط ومراجعة التقارير.');
  const [pkgPerms, setPkgPerms] = useState<Record<string, boolean>>({
    canViewCommandCenter: true,
    canEvaluateRates: true,
    canSubmitRestrictions: false,
    canLaunchPlaybooks: true,
    canImportData: true,
    canManageWebhooks: false,
    canManageFxRates: false,
    canManageProperties: false,
    canViewAuditLog: true,
  });

  const handleSaveCustomPackage = async (e: React.FormEvent) => {
    e.preventDefault();
    onBusyChange(true);
    onFeedback(null);
    try {
      await onSaveRolePackage({
        key: pkgKey,
        baseRole: pkgBaseRole,
        nameEn: pkgNameEn,
        nameAr: pkgNameAr,
        descriptionEn: pkgDescEn,
        descriptionAr: pkgDescAr,
        permissions: pkgPerms,
      });
      setShowBuilder(false);
      onFeedback({
        kind: 'ok',
        text:
          locale === 'ar'
            ? 'تم حفظ حزمة الأدوار المخصصة بنجاح.'
            : 'Saved custom role package under REGIONAL_GM Super Admin.',
      });
    } catch (err) {
      onFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      onBusyChange(false);
    }
  };

  return (
    <section className="promax-card rounded-xl border border-[var(--border-ledger)] bg-[var(--bg-surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-ledger)] pb-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent-brass-soft)] text-[var(--accent-brass)]">
            <Shield className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-[var(--ink-primary)]">{t.rolePackagesTitle}</h2>
            <p className="text-xs text-[var(--ink-muted)]">{t.rolePackagesSubtitle}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowBuilder((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
        >
          <Plus className="h-3.5 w-3.5 text-[var(--accent-brass)]" aria-hidden="true" />
          {t.customPackageBuilderTitle}
        </button>
      </div>

      {/* Role Packages Overview Grid */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {rolePackages.map((pkg) => (
          <div
            key={pkg.id}
            className={`promax-card rounded-xl border p-3.5 text-xs ${
              pkg.isSuperAdmin
                ? 'border-[var(--accent-brass)] bg-[var(--accent-brass-soft)]'
                : 'border-[var(--border-ledger)] bg-[var(--bg-canvas)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[var(--ink-primary)]">
                {locale === 'ar' ? pkg.nameAr : pkg.nameEn}
              </span>
              <StatusBadge tone={pkg.isSuperAdmin ? 'brass' : 'neutral'}>{pkg.baseRole}</StatusBadge>
            </div>
            <p className="mt-1.5 leading-relaxed text-[var(--ink-secondary)]">
              {locale === 'ar' ? pkg.descriptionAr : pkg.descriptionEn}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1">
              {PACKAGE_OVERVIEW_PERMS.filter((p) => pkg.permissions[p.key]).map((p) => (
                <span
                  key={p.key}
                  className="rounded border border-[var(--border-ledger)] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-secondary)]"
                >
                  {locale === 'ar' ? p.labelAr : p.labelEn}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Optional Custom Role Package Builder */}
      {showBuilder ? (
        <form
          onSubmit={handleSaveCustomPackage}
          className="mt-4 space-y-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--ink-primary)]">{t.customPackageBuilderTitle}</h3>
            <span className="text-[11px] text-[var(--ink-muted)]">{t.superAdminReservedNote}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label htmlFor="pkg-key" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.packageKeyLabel}
              </label>
              <input
                id="pkg-key"
                required
                value={pkgKey}
                onChange={(e) => setPkgKey(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 font-mono-num text-xs"
              />
            </div>
            <div>
              <label htmlFor="pkg-base" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.baseRoleTierLabel}
              </label>
              <select
                id="pkg-base"
                value={pkgBaseRole}
                onChange={(e) => setPkgBaseRole(e.target.value as Exclude<RoleCode, 'REGIONAL_GM'>)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs"
              >
                <option value="HOTEL_GM">HOTEL_GM</option>
                <option value="SALES_MANAGER">SALES_MANAGER</option>
                <option value="MARKETING_USER">MARKETING_USER</option>
              </select>
            </div>
            <div>
              <label htmlFor="pkg-en" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.packageNameEnLabel}
              </label>
              <input
                id="pkg-en"
                required
                value={pkgNameEn}
                onChange={(e) => setPkgNameEn(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor="pkg-ar" className="block text-xs font-semibold text-[var(--ink-secondary)]">
                {t.packageNameArLabel}
              </label>
              <input
                id="pkg-ar"
                required
                value={pkgNameAr}
                onChange={(e) => setPkgNameAr(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              aria-label="Description EN"
              value={pkgDescEn}
              onChange={(e) => setPkgDescEn(e.target.value)}
              className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs"
            />
            <input
              aria-label="Description AR"
              value={pkgDescAr}
              onChange={(e) => setPkgDescAr(e.target.value)}
              dir="rtl"
              className="rounded-lg border border-[var(--border-strong)] bg-white px-3 py-1.5 text-xs"
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-4">
            {PACKAGE_OVERVIEW_PERMS.map((perm) => (
              <label
                key={perm.key}
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-ledger)] bg-white px-2.5 py-2 text-xs"
              >
                <input
                  type="checkbox"
                  checked={Boolean(pkgPerms[perm.key])}
                  onChange={(e) =>
                    setPkgPerms((prev) => ({ ...prev, [perm.key]: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-[var(--accent-brass)]"
                />
                <span>{locale === 'ar' ? perm.labelAr : perm.labelEn}</span>
              </label>
            ))}
          </div>
          <button
            type="submit"
            disabled={busy}
            className="login-interactive-btn rounded-lg bg-[var(--ink-primary)] px-4 py-2 text-xs font-semibold text-white"
          >
            {t.savePackageBtn}
          </button>
        </form>
      ) : null}
    </section>
  );
}
