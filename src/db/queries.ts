import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { issues, statusHistory, users, votes } from './schema.ts';
import type { AiFixCheckResult, IssueStatus } from '../shared/constants.ts';

export interface CreateIssueInput {
  title: string;
  complaint: string;
  category: string;
  severity: number;
  department: string;
  location: string;
  note: string;
  photoUrl: string;
  aiTriaged: boolean;
  aiDurationMs: number | null;
  deviceId?: string;
}

export class DuplicateVoteError extends Error {
  public readonly voteCount: number;

  constructor(voteCount: number) {
    super('You already voted "Me too" on this issue from this device.');
    this.name = 'DuplicateVoteError';
    this.voteCount = voteCount;
  }
}

export class IssueNotFoundError extends Error {
  constructor() {
    super('Issue not found.');
    this.name = 'IssueNotFoundError';
  }
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: unknown; cause?: { code?: unknown } };
  return record.code === '23505' || record.cause?.code === '23505';
}

export async function createIssueRecord(input: CreateIssueInput) {
  try {
    return await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(issues)
        .values({
          title: input.title,
          complaint: input.complaint,
          category: input.category,
          severity: input.severity,
          department: input.department,
          location: input.location,
          note: input.note,
          photoUrl: input.photoUrl,
          status: 'open',
          voteCount: 0,
          aiTriaged: input.aiTriaged,
          aiDurationMs: input.aiDurationMs,
          deviceId: input.deviceId ?? null,
        })
        .returning();

      await tx.insert(statusHistory).values({
        issueId: inserted.id,
        fromStatus: null,
        toStatus: 'open',
        changedBy: 'student',
        note: input.aiTriaged
          ? `Issue reported via SnapFix (AI triaged${input.aiDurationMs ? ` in ${(input.aiDurationMs / 1000).toFixed(1)}s` : ''}).`
          : 'Issue reported manually via SnapFix.',
      });

      return inserted;
    });
  } catch (error) {
    console.error('Database issue insert failed:', error);
    throw new Error('Could not save issue report. Please try again.', { cause: error });
  }
}

export async function listIssueRecords(params: {
  status?: IssueStatus;
  sort?: 'newest' | 'severity';
  limit?: number;
  offset?: number;
  deviceId?: string;
}) {
  const safeLimit = Math.min(Math.max(params.limit ?? 12, 1), 50);
  const safeOffset = Math.max(params.offset ?? 0, 0);

  try {
    const orderByClause =
      params.sort === 'severity'
        ? [desc(issues.severity), desc(issues.createdAt)]
        : [desc(issues.createdAt)];

    const whereClause = params.status ? eq(issues.status, params.status) : undefined;

    const [totalRow] = whereClause
      ? await db.select({ total: count() }).from(issues).where(whereClause)
      : await db.select({ total: count() }).from(issues);
    const total = Number(totalRow?.total ?? 0);

    const baseQuery = db
      .select({
        id: issues.id,
        title: issues.title,
        complaint: issues.complaint,
        category: issues.category,
        severity: issues.severity,
        department: issues.department,
        location: issues.location,
        note: issues.note,
        photoUrl: issues.photoUrl,
        afterPhotoUrl: issues.afterPhotoUrl,
        status: issues.status,
        voteCount: issues.voteCount,
        aiTriaged: issues.aiTriaged,
        aiDurationMs: issues.aiDurationMs,
        aiFixCheck: issues.aiFixCheck,
        createdAt: issues.createdAt,
        updatedAt: issues.updatedAt,
      })
      .from(issues);

    const rows = whereClause
      ? await baseQuery
          .where(whereClause)
          .orderBy(...orderByClause)
          .limit(safeLimit)
          .offset(safeOffset)
      : await baseQuery
          .orderBy(...orderByClause)
          .limit(safeLimit)
          .offset(safeOffset);

    let votedSet = new Set<string>();
    if (params.deviceId && params.deviceId.length >= 8 && rows.length > 0) {
      const ids = rows.map((row) => row.id);
      const userVotes = await db
        .select({ issueId: votes.issueId })
        .from(votes)
        .where(and(eq(votes.deviceId, params.deviceId), inArray(votes.issueId, ids)));
      votedSet = new Set(userVotes.map((v) => v.issueId));
    }

    return {
      issues: rows.map((row) => ({
        ...row,
        hasVoted: votedSet.has(row.id),
      })),
      total,
      hasMore: safeOffset + rows.length < total,
      limit: safeLimit,
      offset: safeOffset,
    };
  } catch (error) {
    console.error('Database issue query failed:', error);
    throw new Error('Could not load campus issues. Please try again.', { cause: error });
  }
}

export async function getIssueDetailById(issueId: string, deviceId?: string) {
  try {
    const [issue] = await db
      .select({
        id: issues.id,
        title: issues.title,
        complaint: issues.complaint,
        category: issues.category,
        severity: issues.severity,
        department: issues.department,
        location: issues.location,
        note: issues.note,
        photoUrl: issues.photoUrl,
        afterPhotoUrl: issues.afterPhotoUrl,
        status: issues.status,
        voteCount: issues.voteCount,
        aiTriaged: issues.aiTriaged,
        aiDurationMs: issues.aiDurationMs,
        aiFixCheck: issues.aiFixCheck,
        createdAt: issues.createdAt,
        updatedAt: issues.updatedAt,
      })
      .from(issues)
      .where(eq(issues.id, issueId))
      .limit(1);

    if (!issue) {
      return null;
    }

    const history = await db
      .select({
        id: statusHistory.id,
        issueId: statusHistory.issueId,
        fromStatus: statusHistory.fromStatus,
        toStatus: statusHistory.toStatus,
        changedBy: statusHistory.changedBy,
        note: statusHistory.note,
        createdAt: statusHistory.createdAt,
      })
      .from(statusHistory)
      .where(eq(statusHistory.issueId, issueId))
      .orderBy(asc(statusHistory.createdAt));

    let hasVoted = false;
    if (deviceId && deviceId.length >= 8) {
      const [voteRow] = await db
        .select({ id: votes.id })
        .from(votes)
        .where(and(eq(votes.issueId, issueId), eq(votes.deviceId, deviceId)))
        .limit(1);
      hasVoted = Boolean(voteRow);
    }

    return {
      ...issue,
      hasVoted,
      history,
    };
  } catch (error) {
    console.error('Database issue detail query failed:', error);
    throw new Error('Could not load issue details. Please try again.', { cause: error });
  }
}

export async function addVoteForDevice(issueId: string, deviceId: string) {
  try {
    return await db.transaction(async (tx) => {
      const [existingIssue] = await tx
        .select({ id: issues.id, voteCount: issues.voteCount })
        .from(issues)
        .where(eq(issues.id, issueId))
        .limit(1);

      if (!existingIssue) {
        throw new IssueNotFoundError();
      }

      // Database unique index (issue_id, device_id) strictly enforces one vote per device.
      await tx.insert(votes).values({ issueId, deviceId });

      const [updated] = await tx
        .update(issues)
        .set({
          voteCount: sql`${issues.voteCount} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(issues.id, issueId))
        .returning({ id: issues.id, voteCount: issues.voteCount });

      return {
        issueId: updated.id,
        voteCount: updated.voteCount,
        hasVoted: true,
      };
    });
  } catch (error) {
    if (error instanceof IssueNotFoundError) {
      throw error;
    }
    if (isPgUniqueViolation(error)) {
      // Return current accurate count after unique-constraint rejection.
      const [current] = await db
        .select({ voteCount: issues.voteCount })
        .from(issues)
        .where(eq(issues.id, issueId))
        .limit(1);
      throw new DuplicateVoteError(current?.voteCount ?? 0);
    }
    console.error('Database vote insert failed:', error);
    throw new Error('Could not record your vote. Please try again.', { cause: error });
  }
}

export async function updateIssueStatusByStaff(params: {
  issueId: string;
  toStatus: IssueStatus;
  note: string;
}) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: issues.id, status: issues.status })
        .from(issues)
        .where(eq(issues.id, params.issueId))
        .limit(1);

      if (!existing) {
        throw new IssueNotFoundError();
      }

      const [updated] = await tx
        .update(issues)
        .set({ status: params.toStatus, updatedAt: new Date() })
        .where(eq(issues.id, params.issueId))
        .returning();

      await tx.insert(statusHistory).values({
        issueId: params.issueId,
        fromStatus: existing.status as IssueStatus,
        toStatus: params.toStatus,
        changedBy: 'staff',
        note: params.note || `Status updated to ${params.toStatus.replace('_', ' ')} by staff.`,
      });

      return updated;
    });
  } catch (error) {
    if (error instanceof IssueNotFoundError) throw error;
    console.error('Database staff status update failed:', error);
    throw new Error('Could not update issue status. Please try again.', { cause: error });
  }
}

export async function saveAfterPhotoAndFixCheck(params: {
  issueId: string;
  afterPhotoUrl: string;
  fixCheck: AiFixCheckResult | null;
}) {
  try {
    const [updated] = await db
      .update(issues)
      .set({
        afterPhotoUrl: params.afterPhotoUrl,
        aiFixCheck: params.fixCheck,
        updatedAt: new Date(),
      })
      .where(eq(issues.id, params.issueId))
      .returning();

    if (!updated) {
      throw new IssueNotFoundError();
    }
    return updated;
  } catch (error) {
    if (error instanceof IssueNotFoundError) throw error;
    console.error('Database fix check save failed:', error);
    throw new Error('Could not save after photo and fix check.', { cause: error });
  }
}

export async function recordStaffFixDecision(params: {
  issueId: string;
  decision: 'confirm' | 'reject';
  note: string;
}) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: issues.id,
          status: issues.status,
          aiFixCheck: issues.aiFixCheck,
        })
        .from(issues)
        .where(eq(issues.id, params.issueId))
        .limit(1);

      if (!existing) {
        throw new IssueNotFoundError();
      }

      const targetStatus: IssueStatus = params.decision === 'confirm' ? 'fixed' : 'in_progress';
      const [updated] = await tx
        .update(issues)
        .set({
          status: targetStatus,
          updatedAt: new Date(),
        })
        .where(eq(issues.id, params.issueId))
        .returning();

      const aiSummary = existing.aiFixCheck
        ? ` (AI advisory: ${existing.aiFixCheck.fixed ? 'fixed' : 'not fixed'}, ${existing.aiFixCheck.confidence}%)`
        : '';

      await tx.insert(statusHistory).values({
        issueId: params.issueId,
        fromStatus: existing.status as IssueStatus,
        toStatus: targetStatus,
        changedBy: 'staff',
        note:
          params.note ||
          (params.decision === 'confirm'
            ? `Repair confirmed by staff${aiSummary}.`
            : `Repair rejected by staff${aiSummary}; kept In Progress.`),
      });

      return updated;
    });
  } catch (error) {
    if (error instanceof IssueNotFoundError) throw error;
    console.error('Database staff decision failed:', error);
    throw new Error('Could not record staff decision. Please try again.', { cause: error });
  }
}

export async function getOrCreateUser(uid: string, email: string) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
