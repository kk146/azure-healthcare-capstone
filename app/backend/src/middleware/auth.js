const crypto = require('crypto');

/**
 * OAuth 2.0 / OpenID Connect + RBAC + MFA Enforcement Middleware
 * In production, tokens are issued by Microsoft Entra ID (Azure AD) and verified
 * against the tenant's JWKS endpoint (https://login.microsoftonline.com/<tenant>/discovery/v2.0/keys).
 * This starter implements HS256 JWT issuance/verification with role & MFA claims (`amr: ["pwd", "mfa"]`).
 */
const JWT_SECRET = process.env.JWT_SECRET || 'azure-entra-id-demo-signing-secret-2026';

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input) {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function signToken(payload, expiresInSeconds = 3600) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const body = {
    iss: 'https://login.microsoftonline.com/healthcare-tenant/v2.0',
    aud: 'api://azure-healthcare-portal',
    iat: now,
    exp: now + expiresInSeconds,
    ...payload,
  };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedBody = base64UrlEncode(JSON.stringify(body));
  const signature = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${encodedHeader}.${encodedBody}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  return `${encodedHeader}.${encodedBody}.${signature}`;
}

function verifyToken(token) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [encodedHeader, encodedBody, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${encodedHeader}.${encodedBody}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  const payload = JSON.parse(base64UrlDecode(encodedBody));
  if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
    return null;
  }
  return payload;
}

function authenticate(req) {
  const authHeader = req.headers['authorization'] || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { error: 'Missing or invalid Authorization Bearer token', status: 401 };
  }
  const token = authHeader.slice(7).trim();
  const user = verifyToken(token);
  if (!user) {
    return { error: 'Token expired or invalid signature', status: 401 };
  }
  // Enforce MFA for Doctors and Admins (Conditional Access policy)
  if ((user.role === 'doctor' || user.role === 'admin') && !user.mfaVerified) {
    return { error: 'MFA verification required for Doctor and Admin roles', status: 403 };
  }
  return { user };
}

function authorize(user, allowedRoles) {
  if (!allowedRoles.includes(user.role)) {
    return {
      error: `Forbidden: role '${user.role}' does not have access. Required: ${allowedRoles.join(', ')}`,
      status: 403,
    };
  }
  return { ok: true };
}

module.exports = {
  signToken,
  verifyToken,
  authenticate,
  authorize,
};
