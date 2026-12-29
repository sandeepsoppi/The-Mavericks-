import crypto from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import { staffLoginSchema } from '../../src/shared/validation.ts';

interface VercelRequest extends IncomingMessage {
  method?: string;
  body?: unknown;
}

interface VercelResponse extends ServerResponse {
  status(code: number): VercelResponse;
  json(payload: unknown): void;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const configuredPasscode = process.env['STAFF_PASSCODE']?.trim();
  const signingSecret = process.env['SESSION_SECRET']?.trim() || configuredPasscode;
  if (!configuredPasscode || !signingSecret) {
    res.status(503).json({ error: 'STAFF_PASSCODE is not configured on Vercel.' });
    return;
  }

  const parsed = staffLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter the staff passcode.' });
    return;
  }

  if (!safeEqual(parsed.data.passcode, configuredPasscode)) {
    res.status(401).json({ error: 'Incorrect staff passcode.' });
    return;
  }

  const exp = Date.now() + 8 * 60 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ role: 'staff', exp }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', signingSecret).update(payload).digest('base64url');
  res.status(200).json({ token: `${payload}.${sig}`, expiresAt: new Date(exp).toISOString() });
}
