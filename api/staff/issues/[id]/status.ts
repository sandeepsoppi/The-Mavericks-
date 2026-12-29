import crypto from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import {
  staffStatusUpdateSchema,
  uuidSchema,
} from '../../../../src/shared/validation.ts';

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
  if (req.method !== 'PATCH') {
    res.setHeader('Allow', 'PATCH');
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
  const parsedBody = staffStatusUpdateSchema.safeParse(req.body);
  if (!parsedId.success || !parsedBody.success) {
    res.status(400).json({ error: 'Invalid issue ID or status update payload.' });
    return;
  }

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  };

  const curRes = await fetch(
    `${url}/rest/v1/issues?id=eq.${encodeURIComponent(parsedId.data)}&select=id,status&limit=1`,
    { headers },
  );
  const curRows = (await curRes.json()) as Array<{ id: string; status: string }>;
  if (!curRes.ok || curRows.length === 0) {
    res.status(404).json({ error: 'Issue not found.' });
    return;
  }

  const patchRes = await fetch(
    `${url}/rest/v1/issues?id=eq.${encodeURIComponent(parsedId.data)}`,
    {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status: parsedBody.data.status }),
    },
  );
  const updatedRows = (await patchRes.json()) as Array<Record<string, unknown>>;
  if (!patchRes.ok || updatedRows.length === 0) {
    res.status(500).json({ error: 'Failed to update status in Supabase.' });
    return;
  }

  await fetch(`${url}/rest/v1/status_history`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      issue_id: parsedId.data,
      from_status: curRows[0].status,
      to_status: parsedBody.data.status,
      changed_by: 'staff',
      note:
        parsedBody.data.note ||
        `Status updated to ${parsedBody.data.status.replace('_', ' ')} by staff.`,
    }),
  });

  res.status(200).json({ issue: updatedRows[0] });
}
