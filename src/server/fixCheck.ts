import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { fileURLToPath } from 'url';
import { getGeminiModelName } from './triage.ts';
import { fixCheckOutputSchema } from '../shared/validation.ts';
import type { AiFixCheckResult } from '../shared/constants.ts';

const FIX_CHECK_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 2;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ASSETS_IMAGES_DIR = path.resolve(__dirname, '../assets/images');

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

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Fix check timed out after ${timeoutMs}ms.`);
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

function loadBeforeImageBlock(
  photoUrl: string,
): { type: 'image'; mime_type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string } | null {
  if (!photoUrl) return null;

  const dataMatch = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(photoUrl);
  if (dataMatch) {
    return {
      type: 'image',
      mime_type: dataMatch[1] as 'image/jpeg' | 'image/png' | 'image/webp',
      data: dataMatch[2],
    };
  }

  // Confine local asset reads strictly inside src/assets/images/.
  if (photoUrl.startsWith('/src/assets/images/')) {
    const fileName = photoUrl.slice('/src/assets/images/'.length);
    const resolved = path.resolve(ASSETS_IMAGES_DIR, fileName);
    if (resolved.startsWith(ASSETS_IMAGES_DIR + path.sep) && fs.existsSync(resolved)) {
      const bytes = fs.readFileSync(resolved);
      const ext = path.extname(resolved).toLowerCase();
      const mimeType =
        ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return {
        type: 'image',
        mime_type: mimeType,
        data: bytes.toString('base64'),
      };
    }
  }

  return null;
}

function parseStrictJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  return JSON.parse(unfenced);
}

export class FixCheckFailureError extends Error {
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
    this.name = 'FixCheckFailureError';
    this.code = code;
    this.durationMs = durationMs;
    this.attempts = attempts;
  }
}

export async function runAiFixCheck(params: {
  title: string;
  complaint: string;
  location: string;
  beforePhotoUrl: string;
  afterImageBase64: string;
  afterMimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}): Promise<AiFixCheckResult & { model: string; attempts: number }> {
  const model = getGeminiModelName();
  const overallStart = Date.now();
  let lastCode: 'ai_timeout' | 'ai_invalid' | 'ai_unavailable' = 'ai_unavailable';
  let lastMessage = 'AI fix check could not complete.';

  let ai: GoogleGenAI;
  try {
    ai = getGeminiClient();
  } catch (err) {
    console.error('[SnapFix AI fix-check] Missing API key:', err);
    throw new FixCheckFailureError(
      'AI fix check is unavailable right now. Staff can still confirm or reject manually.',
      'ai_unavailable',
      Date.now() - overallStart,
      0,
    );
  }

  const beforeBlock = loadBeforeImageBlock(params.beforePhotoUrl);

  const systemInstruction = [
    'You are SnapFix Fix-Check Assistant helping campus maintenance staff verify repairs.',
    'Compare the BEFORE state (image if provided, plus text summary) with the AFTER photo.',
    'Return ONLY a JSON object with exact keys: fixed (boolean), confidence (integer 0-100), reason (string, 1-2 concise sentences).',
    'Be conservative: if the photo is blurry, unrelated, shows a different location, or the damage still appears present, set fixed to false.',
    'Note that your answer is advisory only; a human staff member always makes the final decision.',
  ].join(' ');

  const textPrompt = [
    `Reported issue: ${params.title}`,
    `Location: ${params.location}`,
    `Complaint details: ${params.complaint}`,
    beforeBlock
      ? 'Image 1 is the BEFORE photo. Image 2 is the AFTER repair photo.'
      : 'No BEFORE image is attached; inspect the AFTER repair photo against the reported issue.',
    'Does the AFTER photo show the issue is resolved? Return JSON only.',
  ].join('\n');

  const inputBlocks: Array<
    | { type: 'image'; mime_type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }
    | { type: 'text'; text: string }
  > = [];
  if (beforeBlock) {
    inputBlocks.push(beforeBlock);
  }
  inputBlocks.push({
    type: 'image',
    mime_type: params.afterMimeType,
    data: params.afterImageBase64,
  });
  inputBlocks.push({
    type: 'text',
    text: textPrompt,
  });

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const attemptStart = Date.now();
    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: inputBlocks,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                fixed: {
                  type: 'boolean',
                  description: 'Whether the reported issue appears visually resolved.',
                },
                confidence: {
                  type: 'integer',
                  description: 'Confidence score from 0 to 100.',
                },
                reason: {
                  type: 'string',
                  description: 'Concise 1-2 sentence explanation comparing before and after.',
                },
              },
              required: ['fixed', 'confidence', 'reason'],
            },
          },
          store: false,
        }),
        FIX_CHECK_TIMEOUT_MS,
      );

      const attemptMs = Date.now() - attemptStart;
      const rawText = interaction.output_text ?? '';
      if (!rawText.trim()) {
        lastCode = 'ai_invalid';
        lastMessage = 'AI returned an empty fix check.';
        console.warn(
          `[SnapFix AI fix-check] attempt=${attempt}/${MAX_ATTEMPTS} model=${model} duration=${attemptMs}ms status=empty`,
        );
        continue;
      }

      const validated = fixCheckOutputSchema.safeParse(parseStrictJsonObject(rawText));
      if (!validated.success) {
        lastCode = 'ai_invalid';
        lastMessage = 'AI returned an invalid fix-check format.';
        console.warn(
          `[SnapFix AI fix-check] attempt=${attempt}/${MAX_ATTEMPTS} model=${model} duration=${attemptMs}ms status=invalid_schema`,
        );
        continue;
      }

      const totalMs = Date.now() - overallStart;
      console.info(
        `[SnapFix AI fix-check] attempt=${attempt}/${MAX_ATTEMPTS} model=${model} duration=${totalMs}ms status=ok fixed=${validated.data.fixed} confidence=${validated.data.confidence}`,
      );
      return {
        ...validated.data,
        durationMs: totalMs,
        checkedAt: new Date().toISOString(),
        model,
        attempts: attempt,
      };
    } catch (error: unknown) {
      const attemptMs = Date.now() - attemptStart;
      const isTimeout = error instanceof Error && error.name === 'TimeoutError';
      const isSyntax = error instanceof SyntaxError;
      lastCode = isTimeout ? 'ai_timeout' : isSyntax ? 'ai_invalid' : 'ai_unavailable';
      lastMessage = isTimeout
        ? 'AI fix check timed out after 15 seconds.'
        : isSyntax
          ? 'AI returned malformed JSON.'
          : 'AI fix check failed to respond.';
      console.warn(
        `[SnapFix AI fix-check] attempt=${attempt}/${MAX_ATTEMPTS} model=${model} duration=${attemptMs}ms status=${lastCode}`,
        error instanceof Error ? error.message : error,
      );
    }
  }

  throw new FixCheckFailureError(
    `${lastMessage} Staff can still confirm or reject manually.`,
    lastCode,
    Date.now() - overallStart,
    MAX_ATTEMPTS,
  );
}
