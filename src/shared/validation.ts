import { z } from 'zod';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  DEPARTMENTS,
  ISSUE_CATEGORIES,
} from './constants.ts';

export const triageOutputSchema = z.object({
  category: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .refine(
      (val) =>
        (ISSUE_CATEGORIES as readonly string[]).includes(val) || val.length >= 2,
      'Invalid category',
    ),
  severity: z.number().int().min(1).max(5),
  department: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .refine(
      (val) =>
        (DEPARTMENTS as readonly string[]).includes(val) || val.length >= 2,
      'Invalid department',
    ),
  title: z.string().trim().min(5).max(120),
  complaint: z.string().trim().min(10).max(1000),
});

export const triageRequestSchema = z.object({
  imageBase64: z.string().min(20).max(1_000_000),
  mimeType: z.enum(ALLOWED_IMAGE_MIME_TYPES),
  location: z.string().trim().min(2).max(120),
  note: z.string().trim().max(500).optional().default(''),
});

export const createIssueSchema = z.object({
  title: z.string().trim().min(4, 'Title must be at least 4 characters.').max(140),
  complaint: z
    .string()
    .trim()
    .min(8, 'Complaint description must be at least 8 characters.')
    .max(2000),
  category: z.string().trim().min(2, 'Select a category.').max(60),
  severity: z.number().int().min(1).max(5),
  department: z.string().trim().min(2, 'Select a department.').max(80),
  location: z.string().trim().min(2, 'Select a campus location.').max(120),
  note: z.string().trim().max(500).optional().default(''),
  photoUrl: z
    .string()
    .trim()
    .min(1, 'A compressed photo is required.')
    .max(900_000, 'Compressed photo payload is too large.'),
  aiTriaged: z.boolean().optional().default(false),
  aiDurationMs: z.number().int().min(0).max(120_000).nullable().optional().default(null),
  deviceId: z.string().trim().min(8).max(120).optional(),
});

export const uuidSchema = z.string().uuid('Invalid issue ID.');

export const voteRequestSchema = z.object({
  deviceId: z
    .string()
    .trim()
    .min(8, 'Valid device identifier is required.')
    .max(120, 'Device identifier is too long.'),
});

export const staffPasscodeSchema = z.object({
  passcode: z.string().min(6, 'Passcode must be at least 6 characters.').max(128),
});

export const staffLoginSchema = z.object({
  passcode: z.string().min(1, 'Enter the staff passcode.').max(128),
});

export const staffStatusUpdateSchema = z.object({
  status: z.enum(['open', 'in_progress', 'fixed']),
  note: z.string().trim().max(500).optional().default(''),
});

export const fixCheckRequestSchema = z.object({
  afterImageBase64: z.string().min(20).max(1_000_000),
  afterMimeType: z.enum(ALLOWED_IMAGE_MIME_TYPES),
  afterPhotoDataUrl: z.string().trim().min(20).max(900_000),
});

export const fixCheckOutputSchema = z.object({
  fixed: z.boolean(),
  confidence: z.number().int().min(0).max(100),
  reason: z.string().trim().min(5).max(500),
});

export const staffDecisionSchema = z.object({
  decision: z.enum(['confirm', 'reject']),
  note: z.string().trim().max(500).optional().default(''),
});

export function isSafePhotoUrl(url: string): boolean {
  if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url)) {
    return true;
  }
  if (url.startsWith('/src/assets/images/') && !url.includes('..')) {
    return true;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
