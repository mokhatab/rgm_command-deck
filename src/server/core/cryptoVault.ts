import crypto from 'node:crypto';

function deriveTenantKey(tenantSecretHex: string, tenantId: string): Buffer {
  const secretBuf = Buffer.from(tenantSecretHex, 'hex');
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      secretBuf,
      Buffer.from(tenantId, 'utf8'),
      Buffer.from('rgm-mail-auth-vault-v1', 'utf8'),
      32
    )
  );
}

export function encryptTenantSecret(tenantSecretHex: string, tenantId: string, plaintext: string): string {
  const key = deriveTenantKey(tenantSecretHex, tenantId);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptTenantSecret(tenantSecretHex: string, tenantId: string, payload: string): string {
  const [ivHex, tagHex, encHex] = payload.split(':');
  if (!ivHex || !tagHex || !encHex) {
    throw new Error('Invalid encrypted secret envelope');
  }
  const key = deriveTenantKey(tenantSecretHex, tenantId);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
