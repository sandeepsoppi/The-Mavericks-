import type { IncomingMessage, ServerResponse } from 'http';
import { uuidSchema } from '../../src/shared/validation.ts';

interface VercelRequest extends IncomingMessage {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status(code: number): VercelResponse;
  json(payload: unknown): void;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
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

  const deviceId = typeof req.query?.['deviceId'] === 'string' ? req.query['deviceId'].trim() : '';
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };

  const [issueRes, historyRes] = await Promise.all([
    fetch(`${url}/rest/v1/issues?id=eq.${encodeURIComponent(parsedId.data)}&select=*&limit=1`, { headers }),
    fetch(
      `${url}/rest/v1/status_history?issue_id=eq.${encodeURIComponent(parsedId.data)}&select=*&order=created_at.asc`,
      { headers },
    ),
  ]);

  const issueRows = (await issueRes.json()) as Array<Record<string, unknown>>;
  if (!issueRes.ok || !Array.isArray(issueRows) || issueRows.length === 0) {
    res.status(404).json({ error: 'Issue not found.' });
    return;
  }

  const history = historyRes.ok ? await historyRes.json() : [];

  let hasVoted = false;
  if (deviceId.length >= 8) {
    const voteRes = await fetch(
      `${url}/rest/v1/votes?issue_id=eq.${encodeURIComponent(parsedId.data)}&device_id=eq.${encodeURIComponent(deviceId)}&select=id&limit=1`,
      { headers },
    );
    const voteRows = (await voteRes.json()) as unknown[];
    hasVoted = voteRes.ok && Array.isArray(voteRows) && voteRows.length > 0;
  }

  res.status(200).json({
    issue: {
      ...issueRows[0],
      hasVoted,
      history,
    },
  });
}
