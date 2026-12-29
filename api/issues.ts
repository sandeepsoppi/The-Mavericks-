import type { IncomingMessage, ServerResponse } from 'http';
import { createIssueSchema, isSafePhotoUrl } from '../src/shared/validation.ts';

interface VercelRequest extends IncomingMessage {
  method?: string;
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status(code: number): VercelResponse;
  json(payload: unknown): void;
}

function getSupabaseHeaders(): { url: string; headers: Record<string, string> } | null {
  const url = process.env['SUPABASE_URL']?.replace(/\/$/, '');
  const serviceKey = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!url || !serviceKey) return null;
  return {
    url,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const sb = getSupabaseHeaders();
  if (!sb) {
    res.status(503).json({
      error: 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured on the server.',
    });
    return;
  }

  if (req.method === 'GET') {
    const statusParam = typeof req.query?.['status'] === 'string' ? req.query['status'] : '';
    const sortParam = req.query?.['sort'] === 'severity' ? 'severity.desc,created_at.desc' : 'created_at.desc';
    const limit = Math.min(Math.max(Number(req.query?.['limit'] ?? 12), 1), 50);
    const offset = Math.max(Number(req.query?.['offset'] ?? 0), 0);

    const params = new URLSearchParams({
      select: '*',
      order: sortParam,
      limit: String(limit),
      offset: String(offset),
    });
    if (statusParam === 'open' || statusParam === 'in_progress' || statusParam === 'fixed') {
      params.set('status', `eq.${statusParam}`);
    }

    const deviceId = typeof req.query?.['deviceId'] === 'string' ? req.query['deviceId'].trim() : '';

    const response = await fetch(`${sb.url}/rest/v1/issues?${params.toString()}`, {
      headers: {
        ...sb.headers,
        Prefer: 'count=exact',
      },
    });
    const rows = (await response.json()) as Array<{ id: string }>;
    if (!response.ok || !Array.isArray(rows)) {
      res.status(500).json({ error: 'Failed to load issues from Supabase.' });
      return;
    }

    const contentRange = response.headers.get('content-range') ?? '';
    const totalMatch = contentRange.split('/')[1];
    const total = totalMatch && totalMatch !== '*' ? Number.parseInt(totalMatch, 10) : rows.length;

    let votedSet = new Set<string>();
    if (deviceId.length >= 8 && rows.length > 0) {
      const ids = rows.map((r) => r.id).join(',');
      const votesRes = await fetch(
        `${sb.url}/rest/v1/votes?device_id=eq.${encodeURIComponent(deviceId)}&issue_id=in.(${ids})&select=issue_id`,
        { headers: sb.headers },
      );
      if (votesRes.ok) {
        const voteRows = (await votesRes.json()) as Array<{ issue_id: string }>;
        votedSet = new Set(voteRows.map((v) => v.issue_id));
      }
    }

    res.status(200).json({
      issues: rows.map((row) => ({ ...row, hasVoted: votedSet.has(row.id) })),
      total,
      hasMore: offset + rows.length < total,
      limit,
      offset,
    });
    return;
  }

  if (req.method === 'POST') {
    const parsed = createIssueSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Please check all required fields.',
      });
      return;
    }
    if (!isSafePhotoUrl(parsed.data.photoUrl)) {
      res.status(400).json({ error: 'Invalid photo format.' });
      return;
    }

    const insertRes = await fetch(`${sb.url}/rest/v1/issues`, {
      method: 'POST',
      headers: sb.headers,
      body: JSON.stringify({
        title: parsed.data.title,
        complaint: parsed.data.complaint,
        category: parsed.data.category,
        severity: parsed.data.severity,
        department: parsed.data.department,
        location: parsed.data.location,
        note: parsed.data.note,
        photo_url: parsed.data.photoUrl,
        status: 'open',
        vote_count: 0,
        ai_triaged: parsed.data.aiTriaged,
        ai_duration_ms: parsed.data.aiDurationMs,
        device_id: parsed.data.deviceId ?? null,
      }),
    });

    const createdRows = await insertRes.json();
    if (!insertRes.ok || !Array.isArray(createdRows) || createdRows.length === 0) {
      res.status(500).json({ error: 'Failed to save issue report to Supabase.' });
      return;
    }

    const created = createdRows[0] as { id: string };
    await fetch(`${sb.url}/rest/v1/status_history`, {
      method: 'POST',
      headers: sb.headers,
      body: JSON.stringify({
        issue_id: created.id,
        from_status: null,
        to_status: 'open',
        changed_by: 'student',
        note: parsed.data.aiTriaged
          ? 'Issue reported via SnapFix (AI triaged).'
          : 'Issue reported manually via SnapFix.',
      }),
    });

    res.status(201).json({ issue: created });
    return;
  }

  res.setHeader('Allow', 'GET, POST');
  res.status(405).json({ error: 'Method not allowed' });
}
