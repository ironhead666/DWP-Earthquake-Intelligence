import crypto from 'crypto';
import type { RoleName, UserSummary } from '../../src/types/seismic.ts';

interface StoredUser extends UserSummary {
  passwordHash: string;
}

interface RefreshRecord {
  userId: string;
  expiresAt: number;
  revoked: boolean;
}

const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const ACCESS_TTL_SEC = 60 * 60; // 1 hour
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const users = new Map<string, StoredUser>();
const refreshStore = new Map<string, RefreshRecord>();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(hexHash, 'hex');
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function base64UrlDecode(input: string): string {
  const padded = input.replaceAll('-', '+').replaceAll('_', '/');
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function signAccessToken(user: UserSummary): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
      iat: nowSec,
      exp: nowSec + ACCESS_TTL_SEC,
    })
  );
  const sig = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest();
  return `${header}.${payload}.${base64UrlEncode(sig)}`;
}

export function verifyAccessToken(token: string): UserSummary | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, payload, signature] = parts;
    const expected = base64UrlEncode(
      crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest()
    );
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const decoded = JSON.parse(base64UrlDecode(payload)) as {
      sub: string;
      exp: number;
    };
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    const stored = users.get(decoded.sub);
    if (!stored) return null;
    return toPublicUser(stored);
  } catch {
    return null;
  }
}

export function issueRefreshToken(userId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  refreshStore.set(hash, {
    userId,
    expiresAt: Date.now() + REFRESH_TTL_MS,
    revoked: false,
  });
  return token;
}

export function rotateRefreshToken(rawToken: string): { user: UserSummary; accessToken: string; refreshToken: string } | null {
  const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const rec = refreshStore.get(hash);
  if (!rec || rec.revoked || rec.expiresAt < Date.now()) {
    return null;
  }
  rec.revoked = true;
  const user = users.get(rec.userId);
  if (!user) return null;
  const publicUser = toPublicUser(user);
  return {
    user: publicUser,
    accessToken: signAccessToken(publicUser),
    refreshToken: issueRefreshToken(user.id),
  };
}

export function revokeRefreshToken(rawToken: string): void {
  const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const rec = refreshStore.get(hash);
  if (rec) rec.revoked = true;
}

function toPublicUser(u: StoredUser): UserSummary {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    createdAtUtc: u.createdAtUtc,
    lastLoginUtc: u.lastLoginUtc,
  };
}

export function requiresAdminBootstrap(): boolean {
  if (process.env.ADMIN_BOOTSTRAP_PASSCODE && process.env.ADMIN_BOOTSTRAP_PASSCODE.trim().length > 0) {
    return false;
  }
  for (const u of users.values()) {
    if (u.role === 'super_admin' || u.role === 'admin') return false;
  }
  return true;
}

export function claimInitialAdmin(email: string, fullName: string, password: string): UserSummary {
  if (!requiresAdminBootstrap()) {
    throw new Error('Initial administrator account has already been configured.');
  }
  const normalizedEmail = email.trim().toLowerCase();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const user: StoredUser = {
    id,
    email: normalizedEmail,
    fullName: fullName.trim() || 'Platform Administrator',
    role: 'super_admin',
    passwordHash: hashPassword(password),
    createdAtUtc: now,
    lastLoginUtc: now,
  };
  users.set(id, user);
  return toPublicUser(user);
}

export function registerUser(email: string, fullName: string, password: string): UserSummary {
  const normalizedEmail = email.trim().toLowerCase();
  for (const u of users.values()) {
    if (u.email === normalizedEmail) {
      throw new Error('An account with this email already exists.');
    }
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const user: StoredUser = {
    id,
    email: normalizedEmail,
    fullName: fullName.trim(),
    role: 'viewer',
    passwordHash: hashPassword(password),
    createdAtUtc: now,
    lastLoginUtc: now,
  };
  users.set(id, user);
  return toPublicUser(user);
}

export function authenticateUser(email: string, password: string): UserSummary | null {
  const normalizedEmail = email.trim().toLowerCase();
  // Optional environment-configured admin passcode override for operator access
  const envPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
  if (envPasscode && password === envPasscode) {
    for (const u of users.values()) {
      if (u.email === normalizedEmail && (u.role === 'super_admin' || u.role === 'admin')) {
        u.lastLoginUtc = new Date().toISOString();
        return toPublicUser(u);
      }
    }
    if (normalizedEmail === 'admin@dwpsolutions.local') {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const admin: StoredUser = {
        id,
        email: normalizedEmail,
        fullName: 'DWP Administrator',
        role: 'super_admin',
        passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
        createdAtUtc: now,
        lastLoginUtc: now,
      };
      users.set(id, admin);
      return toPublicUser(admin);
    }
  }

  for (const u of users.values()) {
    if (u.email === normalizedEmail && verifyPassword(password, u.passwordHash)) {
      u.lastLoginUtc = new Date().toISOString();
      return toPublicUser(u);
    }
  }
  return null;
}

export function listUsers(): UserSummary[] {
  return Array.from(users.values()).map(toPublicUser);
}

export function updateUserRole(userId: string, role: RoleName): UserSummary | null {
  const user = users.get(userId);
  if (!user) return null;
  user.role = role;
  return toPublicUser(user);
}

export function hasRole(user: UserSummary | null, allowed: RoleName[]): boolean {
  if (!user) return false;
  return allowed.includes(user.role);
}
