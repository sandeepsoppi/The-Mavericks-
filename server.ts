import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  addVoteForDevice,
  createIssueRecord,
  DuplicateVoteError,
  getIssueDetailById,
  IssueNotFoundError,
  listIssueRecords,
  recordStaffFixDecision,
  saveAfterPhotoAndFixCheck,
  updateIssueStatusByStaff,
} from './src/db/queries.ts';
import { runAiTriage, TriageFailureError } from './src/server/triage.ts';
import { FixCheckFailureError, runAiFixCheck } from './src/server/fixCheck.ts';
import {
  claimInitialStaffPasscode,
  getStaffPasscodeStatus,
  issueStaffToken,
  requireStaffAuth,
  verifyStaffPasscode,
} from './src/server/staffAuth.ts';
import {
  createIssueSchema,
  fixCheckRequestSchema,
  isSafePhotoUrl,
  staffDecisionSchema,
  staffLoginSchema,
  staffPasscodeSchema,
  staffStatusUpdateSchema,
  triageRequestSchema,
  uuidSchema,
  voteRequestSchema,
} from './src/shared/validation.ts';
import type { IssueStatus } from './src/shared/constants.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env['PORT'] ?? 3000);
const MAX_DECODED_IMAGE_BYTES = 550 * 1024;

function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/triage', async (req, res) => {
    const parsed = triageRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please attach a valid image (JPEG, PNG, or WebP) and select a location.',
        fallbackToManual: true,
        code: 'validation_error',
      });
      return;
    }

    const decodedBytes = estimateBase64Bytes(parsed.data.imageBase64);
    if (decodedBytes > MAX_DECODED_IMAGE_BYTES) {
      res.status(413).json({
        error: 'Image is larger than 500 KB after compression. Please try another photo.',
        fallbackToManual: true,
        code: 'payload_too_large',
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

      res.json({
        triage: result.triage,
        durationMs: result.durationMs,
        attempts: result.attempts,
        model: result.model,
      });
    } catch (error: unknown) {
      if (error instanceof TriageFailureError) {
        const statusCode = error.code === 'ai_timeout' ? 504 : 502;
        res.status(statusCode).json({
          error: error.message,
          code: error.code,
          fallbackToManual: true,
          durationMs: error.durationMs,
          attempts: error.attempts,
        });
        return;
      }

      console.error('[SnapFix /api/triage] Unexpected error:', error);
      res.status(500).json({
        error: 'AI triage encountered an unexpected error. Please fill in the report manually.',
        code: 'ai_unavailable',
        fallbackToManual: true,
      });
    }
  });

  app.get('/api/issues', async (req, res) => {
    const rawStatus = typeof req.query['status'] === 'string' ? req.query['status'] : undefined;
    const validStatus: IssueStatus | undefined =
      rawStatus === 'open' || rawStatus === 'in_progress' || rawStatus === 'fixed'
        ? rawStatus
        : undefined;
    const sort = req.query['sort'] === 'severity' ? 'severity' : 'newest';
    const limit = Number.parseInt(String(req.query['limit'] ?? '12'), 10);
    const offset = Number.parseInt(String(req.query['offset'] ?? '0'), 10);
    const deviceId =
      typeof req.query['deviceId'] === 'string' ? req.query['deviceId'].trim() : undefined;

    try {
      const page = await listIssueRecords({
        status: validStatus,
        sort,
        limit: Number.isFinite(limit) ? limit : 12,
        offset: Number.isFinite(offset) ? offset : 0,
        deviceId,
      });
      res.json(page);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to load issues.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/issues/:id', async (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params['id']);
    if (!parsedId.success) {
      res.status(400).json({ error: 'Invalid issue ID.' });
      return;
    }

    const deviceId =
      typeof req.query['deviceId'] === 'string' ? req.query['deviceId'].trim() : undefined;

    try {
      const detail = await getIssueDetailById(parsedId.data, deviceId);
      if (!detail) {
        res.status(404).json({ error: 'Issue not found.' });
        return;
      }
      res.json({ issue: detail });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to load issue details.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/issues/:id/vote', async (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params['id']);
    if (!parsedId.success) {
      res.status(400).json({ error: 'Invalid issue ID.' });
      return;
    }

    const parsedBody = voteRequestSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({
        error: parsedBody.error.issues[0]?.message ?? 'Valid device ID is required.',
      });
      return;
    }

    try {
      const result = await addVoteForDevice(parsedId.data, parsedBody.data.deviceId);
      res.status(201).json(result);
    } catch (error: unknown) {
      if (error instanceof IssueNotFoundError) {
        res.status(404).json({ error: 'Issue not found.' });
        return;
      }
      if (error instanceof DuplicateVoteError) {
        res.status(409).json({
          error: error.message,
          alreadyVoted: true,
          hasVoted: true,
          voteCount: error.voteCount,
        });
        return;
      }
      const message = error instanceof Error ? error.message : 'Failed to record vote.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/issues', async (req, res) => {
    const parsed = createIssueSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Please check all required fields.',
      });
      return;
    }

    if (!isSafePhotoUrl(parsed.data.photoUrl)) {
      res.status(400).json({
        error: 'Invalid photo format. Please upload a JPEG, PNG, or WebP image.',
      });
      return;
    }

    try {
      const created = await createIssueRecord({
        title: parsed.data.title,
        complaint: parsed.data.complaint,
        category: parsed.data.category,
        severity: parsed.data.severity,
        department: parsed.data.department,
        location: parsed.data.location,
        note: parsed.data.note,
        photoUrl: parsed.data.photoUrl,
        aiTriaged: parsed.data.aiTriaged,
        aiDurationMs: parsed.data.aiDurationMs ?? null,
        deviceId: parsed.data.deviceId,
      });

      res.status(201).json({ issue: created });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to submit report.';
      res.status(500).json({ error: message });
    }
  });

  // ---------------------------------------------------------------------------
  // Phase 3: Staff auth & protected maintenance actions
  // ---------------------------------------------------------------------------

  app.get('/api/staff/status', async (_req, res) => {
    try {
      const status = await getStaffPasscodeStatus();
      res.json(status);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to check staff status.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/staff/setup', async (req, res) => {
    const parsed = staffPasscodeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Passcode must be at least 6 characters.',
      });
      return;
    }

    try {
      const claimed = await claimInitialStaffPasscode(parsed.data.passcode);
      if (!claimed) {
        res.status(409).json({
          error: 'Staff passcode is already configured. Please sign in instead.',
        });
        return;
      }
      const session = issueStaffToken();
      res.status(201).json({ ...session, source: 'db' });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to set up passcode.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/staff/login', async (req, res) => {
    const parsed = staffLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Enter the staff passcode.',
      });
      return;
    }

    try {
      const result = await verifyStaffPasscode(parsed.data.passcode);
      if (result.source === 'none') {
        res.status(409).json({
          error: 'No staff passcode is configured yet. Create one first.',
          setupRequired: true,
        });
        return;
      }
      if (!result.ok) {
        res.status(401).json({ error: 'Incorrect staff passcode.' });
        return;
      }
      const session = issueStaffToken();
      res.json({ ...session, source: result.source });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Could not verify passcode.';
      res.status(500).json({ error: message });
    }
  });

  app.patch('/api/staff/issues/:id/status', requireStaffAuth, async (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params['id']);
    if (!parsedId.success) {
      res.status(400).json({ error: 'Invalid issue ID.' });
      return;
    }

    const parsedBody = staffStatusUpdateSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({
        error: parsedBody.error.issues[0]?.message ?? 'Invalid status update.',
      });
      return;
    }

    try {
      const updated = await updateIssueStatusByStaff({
        issueId: parsedId.data,
        toStatus: parsedBody.data.status,
        note: parsedBody.data.note,
      });
      res.json({ issue: updated });
    } catch (error: unknown) {
      if (error instanceof IssueNotFoundError) {
        res.status(404).json({ error: 'Issue not found.' });
        return;
      }
      const message = error instanceof Error ? error.message : 'Failed to update status.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/staff/issues/:id/fix-check', requireStaffAuth, async (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params['id']);
    if (!parsedId.success) {
      res.status(400).json({ error: 'Invalid issue ID.' });
      return;
    }

    const parsedBody = fixCheckRequestSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({
        error: 'Please upload a valid compressed after photo (JPEG, PNG, or WebP).',
      });
      return;
    }

    if (!isSafePhotoUrl(parsedBody.data.afterPhotoDataUrl)) {
      res.status(400).json({ error: 'Invalid after-photo format.' });
      return;
    }

    const decodedBytes = estimateBase64Bytes(parsedBody.data.afterImageBase64);
    if (decodedBytes > MAX_DECODED_IMAGE_BYTES) {
      res.status(413).json({
        error: 'After photo must be under 500 KB after compression.',
      });
      return;
    }

    try {
      const issue = await getIssueDetailById(parsedId.data);
      if (!issue) {
        res.status(404).json({ error: 'Issue not found.' });
        return;
      }

      // AI fix check NEVER closes an issue by itself; it only returns an advisory result.
      const checkResult = await runAiFixCheck({
        title: issue.title,
        complaint: issue.complaint,
        location: issue.location,
        beforePhotoUrl: issue.photoUrl,
        afterImageBase64: parsedBody.data.afterImageBase64,
        afterMimeType: parsedBody.data.afterMimeType,
      });

      const saved = await saveAfterPhotoAndFixCheck({
        issueId: parsedId.data,
        afterPhotoUrl: parsedBody.data.afterPhotoDataUrl,
        fixCheck: {
          fixed: checkResult.fixed,
          confidence: checkResult.confidence,
          reason: checkResult.reason,
          durationMs: checkResult.durationMs,
          checkedAt: checkResult.checkedAt,
        },
      });

      res.json({
        issue: saved,
        fixCheck: checkResult,
      });
    } catch (error: unknown) {
      if (error instanceof IssueNotFoundError) {
        res.status(404).json({ error: 'Issue not found.' });
        return;
      }
      if (error instanceof FixCheckFailureError) {
        const saved = await saveAfterPhotoAndFixCheck({
          issueId: parsedId.data,
          afterPhotoUrl: parsedBody.data.afterPhotoDataUrl,
          fixCheck: null,
        }).catch(() => null);

        res.status(error.code === 'ai_timeout' ? 504 : 502).json({
          error: error.message,
          code: error.code,
          durationMs: error.durationMs,
          attempts: error.attempts,
          issue: saved,
        });
        return;
      }
      console.error('[SnapFix /fix-check] Unexpected error:', error);
      res.status(500).json({ error: 'Failed to run AI fix check.' });
    }
  });

  app.post('/api/staff/issues/:id/decision', requireStaffAuth, async (req, res) => {
    const parsedId = uuidSchema.safeParse(req.params['id']);
    if (!parsedId.success) {
      res.status(400).json({ error: 'Invalid issue ID.' });
      return;
    }

    const parsedBody = staffDecisionSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({
        error: parsedBody.error.issues[0]?.message ?? 'Choose confirm or reject.',
      });
      return;
    }

    try {
      const updated = await recordStaffFixDecision({
        issueId: parsedId.data,
        decision: parsedBody.data.decision,
        note: parsedBody.data.note,
      });
      res.json({ issue: updated });
    } catch (error: unknown) {
      if (error instanceof IssueNotFoundError) {
        res.status(404).json({ error: 'Issue not found.' });
        return;
      }
      const message = error instanceof Error ? error.message : 'Failed to save staff decision.';
      res.status(500).json({ error: message });
    }
  });

  const isProd = process.env['NODE_ENV'] === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.info(`SnapFix server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SnapFix server:', err);
  process.exit(1);
});
