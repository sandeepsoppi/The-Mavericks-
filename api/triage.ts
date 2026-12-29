import type { IncomingMessage, ServerResponse } from 'http';
import { runAiTriage, TriageFailureError } from '../src/server/triage.ts';
import { triageRequestSchema } from '../src/shared/validation.ts';

interface VercelRequest extends IncomingMessage {
  method?: string;
  body?: unknown;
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

  const parsed = triageRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Please attach a valid image (JPEG, PNG, or WebP) and select a location.',
      fallbackToManual: true,
      code: 'validation_error',
    });
    return;
  }

  try {
    const result = await runAiTriage({
      imageBase64: parsed.data.imageBase64,
      mimeType: parsed.data.mimeType,
      location: parsed.data.location,
      note: parsed.data.note,
    });

    res.status(200).json({
      triage: result.triage,
      durationMs: result.durationMs,
      attempts: result.attempts,
      model: result.model,
    });
  } catch (error: unknown) {
    if (error instanceof TriageFailureError) {
      res.status(error.code === 'ai_timeout' ? 504 : 502).json({
        error: error.message,
        code: error.code,
        fallbackToManual: true,
        durationMs: error.durationMs,
        attempts: error.attempts,
      });
      return;
    }

    res.status(500).json({
      error: 'AI triage encountered an unexpected error. Please fill in the report manually.',
      code: 'ai_unavailable',
      fallbackToManual: true,
    });
  }
}
