import { relations } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export interface AiFixCheckResult {
  fixed: boolean;
  confidence: number;
  reason: string;
  durationMs?: number;
  checkedAt?: string;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const issues = pgTable(
  'issues',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: text('title').notNull(),
    complaint: text('complaint').notNull(),
    category: text('category').notNull(),
    severity: integer('severity').notNull(),
    department: text('department').notNull(),
    location: text('location').notNull(),
    note: text('note').default('').notNull(),
    photoUrl: text('photo_url').notNull(),
    afterPhotoUrl: text('after_photo_url'),
    status: text('status').default('open').notNull(),
    voteCount: integer('vote_count').default(0).notNull(),
    aiTriaged: boolean('ai_triaged').default(false).notNull(),
    aiDurationMs: integer('ai_duration_ms'),
    aiFixCheck: jsonb('ai_fix_check').$type<AiFixCheckResult | null>(),
    deviceId: text('device_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    check('issues_severity_range', sql`${table.severity} >= 1 AND ${table.severity} <= 5`),
    check('issues_status_valid', sql`${table.status} IN ('open', 'in_progress', 'fixed')`),
  ],
);

export const votes = pgTable(
  'votes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    issueId: uuid('issue_id')
      .references(() => issues.id, { onDelete: 'cascade' })
      .notNull(),
    deviceId: text('device_id').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('votes_issue_device_unique').on(table.issueId, table.deviceId)],
);

export const statusHistory = pgTable(
  'status_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    issueId: uuid('issue_id')
      .references(() => issues.id, { onDelete: 'cascade' })
      .notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    changedBy: text('changed_by').default('student').notNull(),
    note: text('note').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    check(
      'status_history_to_valid',
      sql`${table.toStatus} IN ('open', 'in_progress', 'fixed')`,
    ),
    check(
      'status_history_actor_valid',
      sql`${table.changedBy} IN ('student', 'staff')`,
    ),
  ],
);

export const appConfig = pgTable('app_config', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const issuesRelations = relations(issues, ({ many }) => ({
  votes: many(votes),
  history: many(statusHistory),
}));

export const votesRelations = relations(votes, ({ one }) => ({
  issue: one(issues, {
    fields: [votes.issueId],
    references: [issues.id],
  }),
}));

export const statusHistoryRelations = relations(statusHistory, ({ one }) => ({
  issue: one(issues, {
    fields: [statusHistory.issueId],
    references: [issues.id],
  }),
}));
