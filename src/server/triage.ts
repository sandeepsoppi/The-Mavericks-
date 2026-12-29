import { GoogleGenAI } from '@google/genai';
import { DEPARTMENTS, ISSUE_CATEGORIES } from '../shared/constants.ts';
import { triageOutputSchema } from '../shared/validation.ts';
import type { TriageDraft } from '../shared/constants.ts';

const TRIAGE_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 2; // Initial attempt + 1 retry on timeout or invalid JSON

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey || !apiKey.trim()) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function getGeminiModelName(): string {
  const configured = process.env['GEMINI_MODEL']?.trim();
  return configured && configured.length > 0 ? configured : 'gemini-helium';
}

export interface TriageExecutionResult {
  triage: TriageDraft;
  durationMs: number;
  attempts: number;
  model: string;
}

export class TriageFailureError extends Error {
  public readonly code: 'ai_timeout' | 'ai_invalid' | 'ai_unavailable';
  public readonly durationMs: number;
  public readonly attempts: number;

  constructor(
    message: string,
    code: 'ai_timeout' | 'ai_invalid' | 'ai_unavailable',
    durationMs: number,
    attempts: number,
  ) {
    super(message);
    this.name = 'TriageFailureError';
    this.code = code;
    this.durationMs = durationMs;
    this.attempts = attempts;
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`AI request timed out after ${timeoutMs}ms.`);
      err.name = 'TimeoutError';
      reject(err);
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseStrictJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  return JSON.parse(unfenced);
}

export async function runAiTriage(params: {
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  location: string;
  note: string;
}): Promise<TriageExecutionResult> {
  const model = getGeminiModelName();
  const overallStart = Date.now();
  let lastCode: 'ai_timeout' | 'ai_invalid' | 'ai_unavailable' = 'ai_unavailable';
  let lastMessage = 'AI triage could not analyze the photo.';

  let ai: GoogleGenAI;
  try {
    ai = getGeminiClient();
  } catch (err) {
    const durationMs = Date.now() - overallStart;
    console.error('[SnapFix AI triage] Missing API key configuration:', err);
    throw new TriageFailureError(
      'AI triage is temporarily unavailable. Please fill in the report manually.',
      'ai_unavailable',
      durationMs,
      0,
    );
  }

  const systemInstruction = [
    'You are SnapFix, a concise campus facilities triage assistant.',
    'Examine the attached campus issue photo, location, and optional student note.',
    'Return ONLY a valid JSON object with exact keys: category, severity, department, title, complaint.',
    `Allowed categories (pick the closest): ${ISSUE_CATEGORIES.join(', ')}.`,
    `Allowed departments (pick the closest): ${DEPARTMENTS.join(', ')}.`,
    'Severity must be an integer from 1 (minor cosmetic) to 5 (immediate safety/water/electrical hazard).',
    'title: crisp 5-10 word summary without quotes or emojis.',
    'complaint: 1-3 polite, actionable sentences suitable for a campus maintenance work order.',
    'Keep output brief and factual.',
  ].join(' ');

  const promptText = [
    `Location: ${params.location}`,
    params.note ? `Student note: ${params.note}` : 'Student note: (none provided)',
    'Draft the campus maintenance ticket JSON now.',
  ].join('\n');

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const attemptStart = Date.now();
    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: [
            {
              type: 'image',
              mime_type: params.mimeType,
              data: params.imageBase64,
            },
            {
              type: 'text',
              text: promptText,
            },
          ],
          generation_config: {
            thinking_level: 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                category: {
                  type: 'string',
                  description: `One of: ${ISSUE_CATEGORIES.join(', ')}`,
                },
                severity: {
                  type: 'integer',
                  description: 'Severity rating from 1 (low) to 5 (critical hazard).',
                },
                department: {
                  type: 'string',
                  description: `One of: ${DEPARTMENTS.join(', ')}`,
                },
                title: {
                  type: 'string',
                  description: 'Concise 5-10 word issue title.',
                },
                complaint: {
                  type: 'string',
                  description: 'Actionable 1-3 sentence maintenance complaint.',
                },
              },
              required: ['category', 'severity', 'department', 'title', 'complaint'],
            },
          },
          store: false,
        }),
        TRIAGE_TIMEOUT_MS,
      );

      const attemptMs = Date.now() - attemptStart;
      const rawText = interaction.output_text ?? '';
      if (!rawText.trim()) {
        lastCode = 'ai_invalid';
        lastMessage = 'AI returned an empty response.';
        console.warn(
          `[SnapFix AI triage] attempt=${attempt}/${MAX_ATTEMPTS} model=${model} duration=${attemptMs}ms status=empty`,
        );
        continue;
      }

      const parsedJson = parseStrictJsonObject(rawText);
      const validated = triageOutputSchema.safeParse(parsedJson);
      if (!validated.success) {
        lastCode = 'ai_invalid';
        lastMessage = 'AI response did not match the required JSON format.';
        console.warn(
          `[SnapFix AI triage] attempt=${attempt}/${MAX_ATTEMPTS} model=${model} duration=${attemptMs}ms status=invalid_schema`,
        );
        continue;
      }

      const totalMs = Date.now() - overallStart;
      console.info(
        `[SnapFix AI triage] attempt=${attempt}/${MAX_ATTEMPTS} model=${model} duration=${totalMs}ms status=ok category=${validated.data.category} severity=${validated.data.severity}`,
      );
      return {
        triage: validated.data,
        durationMs: totalMs,
        attempts: attempt,
        model,
      };
    } catch (error: unknown) {
      const attemptMs = Date.now() - attemptStart;
      const isTimeout = error instanceof Error && error.name === 'TimeoutError';
      const isSyntax = error instanceof SyntaxError;
      if (isTimeout) {
        lastCode = 'ai_timeout';
        lastMessage = 'AI triage timed out after 15 seconds.';
      } else if (isSyntax) {
        lastCode = 'ai_invalid';
        lastMessage = 'AI returned malformed JSON.';
      } else {
        lastCode = 'ai_unavailable';
        lastMessage = 'AI triage failed to respond.';
      }
      console.warn(
        `[SnapFix AI triage] attempt=${attempt}/${MAX_ATTEMPTS} model=${model} duration=${attemptMs}ms status=${lastCode}`,
        error instanceof Error ? error.message : error,
      );
    }
  }

  throw new TriageFailureError(
    `${lastMessage} Please review and submit manually.`,
    lastCode,
    Date.now() - overallStart,
    MAX_ATTEMPTS,
  );
}
