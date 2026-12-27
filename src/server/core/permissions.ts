import { resolveEffectivePermissions } from '../../shared/rolePackages';
import type { Membership, RolePermissions } from '../../shared/types';
import { ApiError } from './httpUtils';

export function assertPackagePermission(
  membership: Membership,
  permKey: keyof RolePermissions,
  errorCode = 'FORBIDDEN_PACKAGE_PERMISSION'
) {
  if (membership.status === 'SUSPENDED') {
    throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'Your tenant role account has been suspended by the RGM Super Admin.');
  }
  const effective = resolveEffectivePermissions(membership);
  if (!effective[permKey]) {
    throw new ApiError(
      403,
      errorCode,
      `Role package (${membership.role}) does not include permission: ${permKey}.`
    );
  }
}

export function assertSuperAdminRgm(membership: Membership) {
  if (membership.status === 'SUSPENDED') {
    throw new ApiError(403, 'ACCOUNT_SUSPENDED', 'Your tenant role account is suspended.');
  }
  if (membership.role !== 'REGIONAL_GM') {
    throw new ApiError(
      403,
      'ROLE_FORBIDDEN_RGM_ONLY',
      'Only REGIONAL_GM Super Admin can manage role packages, member accounts, or official mail authentication.'
    );
  }
}

export function assertPropertyAccess(membership: Membership, propertyId: string) {
  if (membership.role === 'REGIONAL_GM') return;
  if (Array.isArray(membership.propertyIds) && membership.propertyIds.length > 0) {
    if (!membership.propertyIds.includes(propertyId)) {
      throw new ApiError(
        403,
        'PROPERTY_SCOPE_DENIED',
        `Your assigned role package does not have access to property ${propertyId}.`
      );
    }
  }
}

export function hasPropertyAccess(membership: Membership, propertyId: string): boolean {
  if (membership.role === 'REGIONAL_GM') return true;
  if (!Array.isArray(membership.propertyIds) || membership.propertyIds.length === 0) return true;
  return membership.propertyIds.includes(propertyId);
}
