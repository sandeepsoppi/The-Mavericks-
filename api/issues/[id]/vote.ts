import type { IncomingMessage, ServerResponse } from 'http';
import { uuidSchema, voteRequestSchema } from '../../../src/shared/validation.ts';

interface VercelRequest extends IncomingMessage {
  method?: string;
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status(code: number): VercelResponse;
  json(payload: unknown): void;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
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
  if (!parsedId.success) {
    res.status(400).json({ error: 'Invalid issue ID.' });
    return;
  }

  const parsedBody = voteRequestSchema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({ error: 'Valid device identifier is required.' });
    return;
  }

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  };

  // Database UNIQUE (issue_id, device_id) rejects duplicate votes with 409 Conflict.
  const insertRes = await fetch(`${url}/rest/v1/votes`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      issue_id: parsedId.data,
      device_id: parsedBody.data.deviceId,
    }),
  });

  if (insertRes.status === 409) {
    const curRes = await fetch(
      `${url}/rest/v1/issues?id=eq.${encodeURIComponent(parsedId.data)}&select=vote_count&limit=1`,
      { headers },
    );
    const rows = (await curRes.json()) as Array<{ vote_count?: number }>;
    res.status(409).json({
      error: 'You already voted "Me too" on this issue from this device.',
      alreadyVoted: true,
      hasVoted: true,
      voteCount: rows[0]?.vote_count ?? 0,
    });
    return;
  }

  if (!insertRes.ok) {
    res.status(500).json({ error: 'Could not record vote.' });
    return;
  }

  // Trigger trg_votes_count increments vote_count atomically in Supabase Postgres.
  const curRes = await fetch(
    `${url}/rest/v1/issues?id=eq.${encodeURIComponent(parsedId.data)}&select=id,vote_count&limit=1`,
    { headers },
  );
  const rows = (await curRes.json()) as Array<{ id: string; vote_count?: number }>;

  res.status(201).json({
    issueId: parsedId.data,
    voteCount: rows[0]?.vote_count ?? 0,
    hasVoted: true,
  });
}
