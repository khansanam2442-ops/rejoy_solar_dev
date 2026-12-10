import crypto from 'crypto';

const ENV_SESSION_SECRET = (process.env.SESSION_SECRET || '').trim();
if (!ENV_SESSION_SECRET) {
  console.warn('[Security] SESSION_SECRET environment variable is not set; using an ephemeral random signing key for this process.');
}
const TOKEN_SECRET = ENV_SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_EXPIRY_SECONDS = 7 * 24 * 60 * 60; // 7 days session lifetime

export interface AuthTokenPayload {
  sub: string; // userId or customerId
  email: string;
  role: string;
  name?: string;
  jti?: string;
  iat: number; // issued at (timestamp in seconds)
  exp: number; // expires at (timestamp in seconds)
}

function base64UrlEncode(str: string): string {
  return Buffer.from(str)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str: string): string {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  return Buffer.from(base64, 'base64').toString('utf8');
}

/**
 * Generate a cryptographically signed HMAC-SHA256 session token
 */
export function generateToken(user: { id: string; email: string; role: string; name?: string }): string {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload: AuthTokenPayload = {
    sub: user.id,
    email: (user.email || '').toLowerCase().trim(),
    role: user.role || 'Admin',
    name: user.name,
    jti: crypto.randomBytes(12).toString('hex'),
    iat: now,
    exp: now + TOKEN_EXPIRY_SECONDS
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

const revokedTokenExpiries = new Map<string, number>();

export function hashTokenForRevocation(token: string): string {
  const clean = token.startsWith('Bearer ') ? token.slice(7).trim() : token.trim();
  return crypto.createHash('sha256').update(clean).digest('hex');
}

function pruneRevokedTokens(nowMs = Date.now()): void {
  if (revokedTokenExpiries.size === 0) return;
  for (const [digest, expMs] of revokedTokenExpiries.entries()) {
    if (expMs <= nowMs) {
      revokedTokenExpiries.delete(digest);
    }
  }
  if (revokedTokenExpiries.size > 10000) {
    const excess = revokedTokenExpiries.size - 8000;
    let removed = 0;
    for (const k of revokedTokenExpiries.keys()) {
      revokedTokenExpiries.delete(k);
      removed++;
      if (removed >= excess) break;
    }
  }
}

export function isOpaqueSessionToken(token: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const cleanToken = token.startsWith('Bearer ') ? token.slice(7).trim() : token.trim();
  return cleanToken.split('.').length !== 3;
}

export function revokeToken(token: string): void {
  if (!token || typeof token !== 'string') return;
  const cleanToken = token.startsWith('Bearer ') ? token.slice(7).trim() : token.trim();
  if (!cleanToken) return;
  pruneRevokedTokens();
  let expMs = Date.now() + TOKEN_EXPIRY_SECONDS * 1000;
  const parts = cleanToken.split('.');
  if (parts.length === 3) {
    try {
      const payload: AuthTokenPayload = JSON.parse(base64UrlDecode(parts[1]));
      if (payload.exp && Number.isFinite(payload.exp)) {
        expMs = Math.max(Date.now() + 60_000, payload.exp * 1000);
      }
    } catch {
      // Keep default TTL if payload is unreadable
    }
  }
  revokedTokenExpiries.set(hashTokenForRevocation(cleanToken), expMs);
}

export function isTokenRevoked(token: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const cleanToken = token.startsWith('Bearer ') ? token.slice(7).trim() : token.trim();
  if (!cleanToken) return false;
  const digest = hashTokenForRevocation(cleanToken);
  const expMs = revokedTokenExpiries.get(digest);
  if (!expMs) return false;
  if (expMs <= Date.now()) {
    revokedTokenExpiries.delete(digest);
    return false;
  }
  return true;
}

/**
 * Verify token signature, expiration, revocation and payload integrity
 */
export function verifyToken(token: string): { valid: boolean; payload?: AuthTokenPayload; error?: string } {
  if (!token || typeof token !== 'string') {
    return { valid: false, error: 'No token provided' };
  }

  // Strip Bearer prefix if present
  const cleanToken = token.startsWith('Bearer ') ? token.slice(7).trim() : token.trim();
  if (isTokenRevoked(cleanToken)) {
    return { valid: false, error: 'Session has been logged out or revoked' };
  }

  const parts = cleanToken.split('.');

  if (parts.length !== 3) {
    return { valid: false, error: 'Malformed token structure' };
  }

  const [encodedHeader, encodedPayload, signature] = parts;
  const expectedSignature = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const sigBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSignature);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, error: 'Invalid token signature' };
  }

  try {
    const payload: AuthTokenPayload = JSON.parse(base64UrlDecode(encodedPayload));
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < now) {
      return { valid: false, error: 'Token expired' };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, error: 'Invalid token payload' };
  }
}
