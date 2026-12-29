import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { appConfig } from '../db/schema.ts';

const CONFIG_KEY = 'staff_passcode_hash';
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

// Ephemeral fallback key keeps sessions signed even if SESSION_SECRET is unset.
const SIGNING_SECRET =
  process.env['SESSION_SECRET']?.trim() || crypto.randomBytes(32).toString('hex');

function timingSafeTextEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Compare against dummy buffer of equal length to avoid timing leak on mismatch
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashPasscode(passcode: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(passcode, salt, 64, (err, derived) => {
      if (err) return reject(err);
      resolve(`${salt}:${derived.toString('hex')}`);
    });
  });
}

function verifyPasscodeHash(passcode: string, stored: string): Promise<boolean> {
  return new Promise((resolve) => {
    const [salt, keyHex] = stored.split(':');
    if (!salt || !keyHex) return resolve(false);
    crypto.scrypt(passcode, salt, 64, (err, derived) => {
      if (err) return resolve(false);
      const storedBuf = Buffer.from(keyHex, 'hex');
      if (storedBuf.length !== derived.length) return resolve(false);
      resolve(crypto.timingSafeEqual(storedBuf, derived));
    });
  });
}

export async function getStaffPasscodeStatus(): Promise<{
  configured: boolean;
  source: 'env' | 'db' | 'none';
}> {
  const envPasscode = process.env['STAFF_PASSCODE']?.trim();
  if (envPasscode && envPasscode.length > 0) {
    return { configured: true, source: 'env' };
  }

  try {
    const [row] = await db
      .select({ value: appConfig.value })
      .from(appConfig)
      .where(eq(appConfig.key, CONFIG_KEY))
      .limit(1);
    if (row?.value) {
      return { configured: true, source: 'db' };
    }
    return { configured: false, source: 'none' };
  } catch (error) {
    console.error('[SnapFix staff auth] Failed to read staff config:', error);
    throw new Error('Could not check staff passcode status.', { cause: error });
  }
}

export async function claimInitialStaffPasscode(passcode: string): Promise<boolean> {
  const envPasscode = process.env['STAFF_PASSCODE']?.trim();
  if (envPasscode && envPasscode.length > 0) {
    return false;
  }

  const hashed = await hashPasscode(passcode);
  try {
    const inserted = await db
      .insert(appConfig)
      .values({ key: CONFIG_KEY, value: hashed })
      .onConflictDoNothing()
      .returning({ key: appConfig.key });
    return inserted.length > 0;
  } catch (error) {
    console.error('[SnapFix staff auth] Failed to claim initial staff passcode:', error);
    throw new Error('Could not save staff passcode.', { cause: error });
  }
}

export async function verifyStaffPasscode(passcode: string): Promise<{
  ok: boolean;
  source: 'env' | 'db' | 'none';
}> {
  const envPasscode = process.env['STAFF_PASSCODE']?.trim();
  if (envPasscode && envPasscode.length > 0) {
    return {
      ok: timingSafeTextEqual(passcode, envPasscode),
      source: 'env',
    };
  }

  try {
    const [row] = await db
      .select({ value: appConfig.value })
      .from(appConfig)
      .where(eq(appConfig.key, CONFIG_KEY))
      .limit(1);
    if (!row?.value) {
      return { ok: false, source: 'none' };
    }
    const ok = await verifyPasscodeHash(passcode, row.value);
    return { ok, source: 'db' };
  } catch (error) {
    console.error('[SnapFix staff auth] Failed to verify staff passcode:', error);
    throw new Error('Could not verify passcode right now.', { cause: error });
  }
}

export function issueStaffToken(): { token: string; expiresAt: string } {
  const exp = Date.now() + TOKEN_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ role: 'staff', exp }), 'utf8').toString(
    'base64url',
  );
  const sig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  return {
    token: `${payload}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyStaffToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, providedSig] = parts;
  if (!payload || !providedSig) return false;

  const expectedSig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(payload)
    .digest('base64url');

  if (!timingSafeTextEqual(providedSig, expectedSig)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'staff' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

export function requireStaffAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Staff sign-in required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token || !verifyStaffToken(token)) {
    res.status(401).json({ error: 'Staff session expired or invalid. Please sign in again.' });
    return;
  }
  next();
}
