import crypto from 'node:crypto';

// GST provider keys are stored encrypted. The key comes from SECRETS_KEY, or JWT_SECRET when that is
// not set — if either changes, the Super Admin has to enter the provider key again.
const key = () => crypto.createHash('sha256').update(String(process.env.SECRETS_KEY || process.env.JWT_SECRET || '')).digest();

export function encryptSecret(plain) {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), body.toString('base64')].join(':');
}

export function decryptSecret(stored) {
  if (!stored) return '';
  try {
    const [version, iv, tag, body] = String(stored).split(':');
    if (version !== 'v1') return '';
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export const maskSecret = (plain) => (plain ? `•••• ${String(plain).slice(-4)}` : '');
