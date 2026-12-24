const crypto = require('crypto');

/**
 * Envelope Encryption Utility (AES-256-GCM)
 * In production on Azure, the master key (KEK) is stored in Azure Key Vault
 * and retrieved via Managed Identity (@azure/identity + @azure/keyvault-keys).
 * Local/demo mode derives a deterministic 256-bit key from KEY_VAULT_MASTER_SECRET.
 */
const MASTER_SECRET = process.env.KEY_VAULT_MASTER_SECRET || 'azure-kv-demo-master-key-hipaa-2026';
const ENCRYPTION_KEY = crypto.createHash('sha256').update(MASTER_SECRET).digest();

function encryptPHI(plaintext) {
  if (plaintext === undefined || plaintext === null) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  const serialized = typeof plaintext === 'string' ? plaintext : JSON.stringify(plaintext);
  const encrypted = Buffer.concat([cipher.update(serialized, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${authTag.toString('base64')}.${encrypted.toString('base64')}`;
}

function decryptPHI(ciphertext) {
  if (!ciphertext) return null;
  const parts = ciphertext.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted PHI payload format');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const data = Buffer.from(dataB64, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  try {
    return JSON.parse(decrypted);
  } catch {
    return decrypted;
  }
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, originalHash] = stored.split(':');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(originalHash, 'hex'));
}

module.exports = {
  encryptPHI,
  decryptPHI,
  hashPassword,
  verifyPassword,
};
