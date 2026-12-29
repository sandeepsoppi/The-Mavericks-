import crypto from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import {
  fixCheckRequestSchema,
  isSafePhotoUrl,
  uuidSchema,
} from '../../../../src/shared/validation.ts';
import { FixCheckFailureError, runAiFixCheck } from '../../../../src/server/fixCheck.ts';

interface VercelRequest extends IncomingMessage {
  method?: string;
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status(code: number): VercelResponse;
  json(payload: unknown): void;
}

function verifyBearer(authHeader: string | undefined): boolean {
  const secret =
    process.env['SESSION_SECRET']?.trim() || process.env['STAFF_PASSCODE']?.trim();
  if (!secret || !authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  if (!verifyBearer(req.headers.authorization)) {
    res.status(401).json({ error: 'Unauthorized: staff session required.' });
    return;
  }

  const url = process.env['SUPABASE_URL']?.replace(/\/$/, '');
  const serviceKey = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!url || !serviceKey) {
    res.status(503).json({ error: 'Supabase environment variables are not configured.' });
    return;
  }

  const rawId = Array.isArray(req.query?.['id']) ? req.query?.['id'][0] : req.query?.['id'];
  const parsedId = uuidSchema.safeParse(rawId);
  const parsedBody = fixCheckRequestSchema.safeParse(req.body);
  if (!parsedId.success || !parsedBody.success || !isSafePhotoUrl(parsedBody.data.afterPhotoDataUrl)) {
    res.status(400).json({ error: 'Invalid issue ID or after-photo payload.' });
    return;
  }

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  };

  const curRes = await fetch(
    `${url}/rest/v1/issues?id=eq.${encodeURIComponent(parsedId.data)}&select=id,title,complaint,location,photo_url&limit=1`,
    { headers },
  );
  const rows = (await curRes.json()) as Array<{
    title: string;
    complaint: string;
    location: string;
    photo_url: string;
  }>;
  if (!curRes.ok || rows.length === 0) {
    res.status(404).json({ error: 'Issue not found.' });
    return;
  }

  try {
    const check = await runAiFixCheck({
      title: rows[0].title,
      complaint: rows[0].complaint,
      location: rows[0].location,
      beforePhotoUrl: rows[0].photo_url,
      afterImageBase64: parsedBody.data.afterImageBase64,
      afterMimeType: parsedBody.data.afterMimeType,
    });

    const patchRes = await fetch(
      `${url}/rest/v1/issues?id=eq.${encodeURIComponent(parsedId.data)}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          after_photo_url: parsedBody.data.afterPhotoDataUrl,
          ai_fix_check: {
            fixed: check.fixed,
            confidence: check.confidence,
            reason: check.reason,
            durationMs: check.durationMs,
            checkedAt: check.checkedAt,
          },
        }),
      },
    );
    const updated = (await patchRes.json()) as Array<Record<string, unknown>>;
    res.status(200).json({ issue: updated[0], fixCheck: check });
  } catch (error: unknown) {
    if (error instanceof FixCheckFailureError) {
      res.status(error.code === 'ai_timeout' ? 504 : 502).json({
        error: error.message,
        code: error.code,
        durationMs: error.durationMs,
      });
      return;
    }
    res.status(500).json({ error: 'AI fix check failed.' });
  }
}
