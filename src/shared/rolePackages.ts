import type { Membership, RoleCode, RolePackage, RolePermissions } from './types';

export const DEFAULT_ROLE_PACKAGES: Record<
  RoleCode,
  {
    key: RoleCode;
    nameEn: string;
    nameAr: string;
    descriptionEn: string;
    descriptionAr: string;
    isSuperAdmin: boolean;
    permissions: RolePermissions;
  }
> = {
  REGIONAL_GM: {
    key: 'REGIONAL_GM',
    nameEn: 'Regional GM (Super Admin)',
    nameAr: 'المدير الإقليمي (المسؤول الأعلى)',
    descriptionEn:
      'Portfolio Super Admin: creates role packages & accounts, authenticates official mail & domain sync, and unlocks TOTP MFA channel & conflict gates.',
    descriptionAr:
      'المسؤول الأعلى للمجموعة: إنشاء حزم الأدوار والحسابات، توثيق البريد الرسمي والمزامنة التلقائية، واعتماد بوابات TOTP MFA.',
    isSuperAdmin: true,
    permissions: {
      canViewCommandCenter: true,
      canEvaluateRates: true,
      canSubmitRestrictions: true,
      canApproveRgmGates: true,
      canOverrideConflicts: true,
      canLaunchPlaybooks: true,
      canImportData: true,
      canManageWebhooks: true,
      canManageFxRates: true,
      canManageProperties: true,
      canManageRolePackages: true,
      canManageMailAuth: true,
      canViewAuditLog: true,
    },
  },
  HOTEL_GM: {
    key: 'HOTEL_GM',
    nameEn: 'Hotel GM (Property Operations Package)',
    nameAr: 'مدير الفندق (حزمة تشغيل الفندق)',
    descriptionEn:
      'Property executive for assigned hotels: evaluates displacement, submits PENDING_RGM holds, runs playbooks, manages property FX/rooms, and views audits.',
    descriptionAr:
      'مدير تنفيذي للفنادق المحددة: تقييم الإزاحة، رفع طلبات تقييد القنوات للمدير الإقليمي، تشغيل الخطط، وإدارة الفندق.',
    isSuperAdmin: false,
    permissions: {
      canViewCommandCenter: true,
      canEvaluateRates: true,
      canSubmitRestrictions: true,
      canApproveRgmGates: false,
      canOverrideConflicts: false,
      canLaunchPlaybooks: true,
      canImportData: true,
      canManageWebhooks: true,
      canManageFxRates: true,
      canManageProperties: true,
      canManageRolePackages: false,
      canManageMailAuth: false,
      canViewAuditLog: true,
    },
  },
  SALES_MANAGER: {
    key: 'SALES_MANAGER',
    nameEn: 'Sales Manager (Commercial & B2B Package)',
    nameAr: 'مدير المبيعات (حزمة الشركات والوكالات)',
    descriptionEn:
      'Commercial & MICE desk: checks special-rate fencing, escalates channel restrictions, imports CSV/Excel leads & rate sheets, and runs inbound webhooks.',
    descriptionAr:
      'مكتب المبيعات والشركات: فحص قيود الأسعار الخاصة، رفع طلبات التقييد، استيراد ملفات CSV/Excel، وإدارة الويب هوك.',
    isSuperAdmin: false,
    permissions: {
      canViewCommandCenter: true,
      canEvaluateRates: true,
      canSubmitRestrictions: true,
      canApproveRgmGates: false,
      canOverrideConflicts: false,
      canLaunchPlaybooks: true,
      canImportData: true,
      canManageWebhooks: true,
      canManageFxRates: false,
      canManageProperties: false,
      canManageRolePackages: false,
      canManageMailAuth: false,
      canViewAuditLog: false,
    },
  },
  MARKETING_USER: {
    key: 'MARKETING_USER',
    nameEn: 'Marketing Growth (Campaigns & Leisure Package)',
    nameAr: 'فريق التسويق (حزمة الحملات والنمو)',
    descriptionEn:
      'Demand & acquisition monitor: inspects Command Center acquisition costs, runs Leisure/Long-Stay playbooks, and monitors inbound lead webhooks.',
    descriptionAr:
      'متابعة تكاليف الاستحواذ: استعراض مؤشرات مركز القيادة، تشغيل خطط الترفيه والإقامة الطويلة، ومراقبة تدفقات العملاء.',
    isSuperAdmin: false,
    permissions: {
      canViewCommandCenter: true,
      canEvaluateRates: false,
      canSubmitRestrictions: false,
      canApproveRgmGates: false,
      canOverrideConflicts: false,
      canLaunchPlaybooks: true,
      canImportData: false,
      canManageWebhooks: true,
      canManageFxRates: false,
      canManageProperties: false,
      canManageRolePackages: false,
      canManageMailAuth: false,
      canViewAuditLog: false,
    },
  },
};

export function sanitizePermissionsForBaseRole(
  baseRole: RoleCode,
  raw?: Partial<RolePermissions>
): RolePermissions {
  const baseline = DEFAULT_ROLE_PACKAGES[baseRole].permissions;
  if (baseRole === 'REGIONAL_GM') {
    return { ...DEFAULT_ROLE_PACKAGES.REGIONAL_GM.permissions };
  }
  return {
    canViewCommandCenter: raw?.canViewCommandCenter ?? baseline.canViewCommandCenter,
    canEvaluateRates: raw?.canEvaluateRates ?? baseline.canEvaluateRates,
    canSubmitRestrictions: raw?.canSubmitRestrictions ?? baseline.canSubmitRestrictions,
    canApproveRgmGates: false,
    canOverrideConflicts: false,
    canLaunchPlaybooks: raw?.canLaunchPlaybooks ?? baseline.canLaunchPlaybooks,
    canImportData: raw?.canImportData ?? baseline.canImportData,
    canManageWebhooks: raw?.canManageWebhooks ?? baseline.canManageWebhooks,
    canManageFxRates: raw?.canManageFxRates ?? baseline.canManageFxRates,
    canManageProperties: raw?.canManageProperties ?? baseline.canManageProperties,
    canManageRolePackages: false,
    canManageMailAuth: false,
    canViewAuditLog: raw?.canViewAuditLog ?? baseline.canViewAuditLog,
  };
}

export function resolveEffectivePermissions(membership?: Membership | null): RolePermissions {
  if (!membership) {
    return DEFAULT_ROLE_PACKAGES.MARKETING_USER.permissions;
  }
  return sanitizePermissionsForBaseRole(membership.role, membership.permissions);
}

export function buildDefaultRolePackageDocs(
  tenantId: string,
  ownerUid: string,
  memberUids: string[],
  now: string
): RolePackage[] {
  return (Object.keys(DEFAULT_ROLE_PACKAGES) as RoleCode[]).map((roleKey) => {
    const def = DEFAULT_ROLE_PACKAGES[roleKey];
    return {
      id: `${tenantId}_pkg_${roleKey.toLowerCase()}`,
      tenantId,
      key: def.key,
      baseRole: roleKey,
      nameEn: def.nameEn,
      nameAr: def.nameAr,
      descriptionEn: def.descriptionEn,
      descriptionAr: def.descriptionAr,
      isSystemDefault: true,
      isSuperAdmin: def.isSuperAdmin,
      permissions: { ...def.permissions },
      updatedAt: now,
      ownerUid,
      memberUids,
    };
  });
}

export function isOfficialEmailForDomain(email: string | undefined, officialDomain: string | undefined): boolean {
  if (!email || !officialDomain) return false;
  const parts = email.trim().toLowerCase().split('@');
  if (parts.length !== 2) return false;
  return parts[1] === officialDomain.trim().toLowerCase();
}
