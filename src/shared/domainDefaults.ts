export const DEFAULT_OFFICIAL_DOMAIN =
  (typeof process !== 'undefined' ? process.env?.OFFICIAL_DOMAIN : undefined)
    ?.trim()
    .toLowerCase()
    .replace(/^@/, '') || 'retalview-rgm.store';

export const PRIMARY_ADMIN_EMAIL =
  (typeof process !== 'undefined' ? process.env?.PRIMARY_ADMIN_EMAIL : undefined)?.trim().toLowerCase() ||
  'khatab@retalview-rgm.store';

export const DEFAULT_SMTP_HOST = 'smtp.hostinger.com';
export const DEFAULT_IMAP_HOST = 'imap.hostinger.com';

export const LEGACY_DEFAULT_DOMAINS = new Set(['retalviewgroup.com']);
export const LEGACY_DEFAULT_MAIL_HOSTS = new Set(['mail.retalviewgroup.com']);
export const LEGACY_DEFAULT_SENDER_EMAILS = new Set(['rgm@retalviewgroup.com']);

export function resolveDefaultMailSettings(domainInput?: string): {
  officialDomain: string;
  senderEmail: string;
  authUsername: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
} {
  const normalized = (domainInput || DEFAULT_OFFICIAL_DOMAIN).trim().toLowerCase().replace(/^@/, '');
  const isDefaultStore = normalized === 'retalview-rgm.store';
  const defaultAddress = isDefaultStore ? PRIMARY_ADMIN_EMAIL : `rgm@${normalized}`;

  return {
    officialDomain: normalized,
    senderEmail: defaultAddress,
    authUsername: defaultAddress,
    smtpHost: isDefaultStore ? DEFAULT_SMTP_HOST : `mail.${normalized}`,
    smtpPort: 465,
    smtpSecure: true,
    imapHost: isDefaultStore ? DEFAULT_IMAP_HOST : `mail.${normalized}`,
    imapPort: 993,
    imapSecure: true,
  };
}
