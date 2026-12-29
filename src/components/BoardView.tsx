import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronRight,
  Loader2,
  RefreshCw,
  ThumbsUp,
} from 'lucide-react';
import {
  SEVERITY_LABELS,
  type IssueRecord,
  type IssueStatus,
} from '../shared/constants.ts';
import { getOrCreateDeviceId } from '../lib/deviceId.ts';
import { IssueThumbnail } from './IssueThumbnail.tsx';

const PAGE_SIZE = 12;

type FilterValue = 'all' | IssueStatus;
type SortValue = 'newest' | 'severity';

interface BoardViewProps {
  onSelectIssue: (issueId: string) => void;
  refreshToken: number;
}

const FILTER_OPTIONS: Array<{ value: FilterValue; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'fixed', label: 'Fixed' },
];

function formatStatusLabel(status: IssueStatus): string {
  if (status === 'in_progress') return 'In Progress';
  if (status === 'fixed') return 'Fixed';
  return 'Open';
}

function getStatusTextColor(status: IssueStatus): string {
  if (status === 'fixed') return 'text-[#15803D]';
  if (status === 'in_progress') return 'text-[#B45309]';
  return 'text-[#1D4ED8]';
}

function getSeverityTextColor(severity: number): string {
  if (severity >= 4) return 'text-[#B91C1C]';
  if (severity === 3) return 'text-[#B45309]';
  return 'text-[#475569]';
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.max(1, Math.floor(diffMs / 60_000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function BoardView({ onSelectIssue, refreshToken }: BoardViewProps) {
  const [filter, setFilter] = useState<FilterValue>('all');
  const [sort, setSort] = useState<SortValue>('newest');
  const [issues, setIssues] = useState<IssueRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voteNotice, setVoteNotice] = useState<{
    issueId: string;
    message: string;
    kind: 'ok' | 'info' | 'error';
  } | null>(null);
  const [votingIds, setVotingIds] = useState<Set<string>>(() => new Set());

  const fetchPage = useCallback(
    async (offset: number, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const deviceId = getOrCreateDeviceId();
        const params = new URLSearchParams({
          sort,
          limit: String(PAGE_SIZE),
          offset: String(offset),
          deviceId,
        });
        if (filter !== 'all') {
          params.set('status', filter);
        }

        const res = await fetch(`/api/issues?${params.toString()}`);
        const data = (await res.json().catch(() => ({}))) as {
          issues?: IssueRecord[];
          total?: number;
          hasMore?: boolean;
          error?: string;
        };

        if (!res.ok || !Array.isArray(data.issues)) {
          throw new Error(data.error ?? 'Failed to load campus board.');
        }

        setIssues((prev) => {
          if (!append) return data.issues!;
          const seen = new Set(prev.map((item) => item.id));
          return [...prev, ...data.issues!.filter((item) => !seen.has(item.id))];
        });
        setTotal(typeof data.total === 'number' ? data.total : data.issues.length);
        setHasMore(Boolean(data.hasMore));
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to load campus issues.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [filter, sort],
  );

  useEffect(() => {
    void fetchPage(0, false);
  }, [fetchPage, refreshToken]);

  async function handleVote(e: React.MouseEvent, issue: IssueRecord) {
    e.stopPropagation();
    if (votingIds.has(issue.id) || issue.hasVoted) return;

    setVoteNotice(null);
    setVotingIds((prev) => new Set(prev).add(issue.id));

    try {
      const res = await fetch(`/api/issues/${encodeURIComponent(issue.id)}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: getOrCreateDeviceId() }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        voteCount?: number;
        hasVoted?: boolean;
        alreadyVoted?: boolean;
        error?: string;
      };

      if (res.status === 409 && data.alreadyVoted) {
        setIssues((prev) =>
          prev.map((item) =>
            item.id === issue.id
              ? {
                  ...item,
                  hasVoted: true,
                  voteCount: typeof data.voteCount === 'number' ? data.voteCount : item.voteCount,
                }
              : item,
          ),
        );
        setVoteNotice({
          issueId: issue.id,
          kind: 'info',
          message: 'Already voted on this issue from this device.',
        });
        return;
      }

      if (!res.ok) {
        setVoteNotice({
          issueId: issue.id,
          kind: 'error',
          message: data.error ?? 'Could not save vote. Please try again.',
        });
        return;
      }

      setIssues((prev) =>
        prev.map((item) =>
          item.id === issue.id
            ? {
                ...item,
                hasVoted: true,
                voteCount: typeof data.voteCount === 'number' ? data.voteCount : item.voteCount + 1,
              }
            : item,
        ),
      );
      setVoteNotice({
        issueId: issue.id,
        kind: 'ok',
        message: 'Vote recorded — thanks for confirming this issue.',
      });
    } catch {
      setVoteNotice({
        issueId: issue.id,
        kind: 'error',
        message: 'Network error while recording vote.',
      });
    } finally {
      setVotingIds((prev) => {
        const next = new Set(prev);
        next.delete(issue.id);
        return next;
      });
    }
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="max-w-xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111827] text-balance">
            Campus issue board
          </h1>
          <p className="text-sm sm:text-base text-[#4B5563] mt-1">
            Browse reported issues and tap “Me too” to help maintenance prioritize urgent fixes.
          </p>
        </div>

        <p className="text-xs font-mono tabular-nums text-[#64748B] shrink-0">
          {loading ? 'Loading…' : `Showing ${issues.length} of ${total}`}
        </p>
      </div>

      {/* Filter & sort toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter issues by status"
          className="inline-flex items-center gap-1 p-1 bg-[#E5E7EB]/70 rounded-xl overflow-x-auto max-w-full"
        >
          {FILTER_OPTIONS.map((option) => {
            const active = filter === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(option.value)}
                className={`min-h-[44px] px-3.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8] ${
                  active
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="board-sort" className="text-xs font-medium text-[#4B5563] whitespace-nowrap">
            Sort by
          </label>
          <select
            id="board-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortValue)}
            className="min-h-[44px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8]"
          >
            <option value="newest">Newest first</option>
            <option value="severity">Highest severity</option>
          </select>
        </div>
      </div>

      {voteNotice ? (
        <p
          role="status"
          className={`text-sm px-4 py-2.5 rounded-xl border ${
            voteNotice.kind === 'error'
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              : voteNotice.kind === 'info'
                ? 'bg-[#F8FAFC] border-[#CBD5E1] text-[#334155]'
                : 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
          }`}
        >
          {voteNotice.message}
        </p>
      ) : null}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((slot) => (
            <div
              key={slot}
              className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden animate-pulse"
            >
              <div className="aspect-[4/3] bg-[#E5E7EB]" />
              <div className="p-4 space-y-2.5">
                <div className="h-3 w-1/2 bg-[#E5E7EB] rounded" />
                <div className="h-5 w-11/12 bg-[#E5E7EB] rounded" />
                <div className="h-3 w-2/3 bg-[#E5E7EB] rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="bg-white border border-[#FECACA] rounded-2xl p-6 text-center max-w-md mx-auto">
          <AlertCircle className="w-6 h-6 text-[#B91C1C] mx-auto mb-2" aria-hidden="true" />
          <h2 className="text-base font-semibold text-[#111827]">Could not load issues</h2>
          <p className="text-sm text-[#64748B] mt-1">{error}</p>
          <button
            type="button"
            onClick={() => void fetchPage(0, false)}
            className="mt-4 min-h-[44px] px-4 rounded-xl bg-[#111827] text-white text-sm font-medium inline-flex items-center gap-2 hover:bg-[#1F2937]"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Try again
          </button>
        </div>
      ) : issues.length === 0 ? (
        <div className="bg-white border border-[#E5E7EB] rounded-2xl p-8 text-center max-w-md mx-auto">
          <h2 className="text-base font-semibold text-[#111827]">
            No {filter === 'all' ? '' : `${formatStatusLabel(filter).toLowerCase()} `}issues found
          </h2>
          <p className="text-sm text-[#64748B] mt-1">
            Try switching the status filter to see all campus maintenance reports.
          </p>
          {filter !== 'all' ? (
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="mt-4 min-h-[44px] px-4 rounded-xl border border-[#CBD5E1] bg-white text-sm font-medium text-[#111827] hover:bg-[#F8FAFC]"
            >
              Show all issues
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {issues.map((issue, idx) => {
              const sev = SEVERITY_LABELS[issue.severity] ?? SEVERITY_LABELS[3];
              const isVoting = votingIds.has(issue.id);
              const voted = Boolean(issue.hasVoted);

              return (
                <article
                  key={issue.id}
                  onClick={() => onSelectIssue(issue.id)}
                  className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden flex flex-col cursor-pointer hover:border-[#94A3B8] transition-colors"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-[#EEF1F4]">
                    <IssueThumbnail
                      src={issue.photoUrl}
                      alt={issue.title}
                      category={issue.category}
                      location={issue.location}
                      className="w-full h-full"
                      eager={idx < 3}
                    />
                  </div>

                  <div className="p-4 flex-1 flex flex-col">
                    <p className="text-xs flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[#64748B]">
                      <span className={`font-semibold ${getStatusTextColor(issue.status)}`}>
                        {formatStatusLabel(issue.status)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-mono tabular-nums font-medium ${getSeverityTextColor(issue.severity)}`}>
                        S{issue.severity} {sev.label}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{issue.category}</span>
                    </p>

                    <h2 className="text-base font-semibold text-[#111827] leading-snug mt-1.5 line-clamp-2">
                      {issue.title}
                    </h2>

                    <p className="text-xs text-[#64748B] mt-2 flex items-center gap-x-1.5 mt-auto pt-3">
                      <span className="truncate">{issue.location}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums shrink-0">
                        {formatRelativeTime(issue.createdAt)}
                      </span>
                    </p>
                  </div>

                  <div className="border-t border-[#E5E7EB] px-3 py-2 flex items-center justify-between gap-2 bg-[#F8FAFC]/60">
                    <button
                      type="button"
                      onClick={(e) => void handleVote(e, issue)}
                      disabled={isVoting || voted}
                      aria-pressed={voted}
                      aria-label={
                        voted
                          ? `Already voted on ${issue.title}, ${issue.voteCount} votes`
                          : `Vote Me too on ${issue.title}, currently ${issue.voteCount} votes`
                      }
                      className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8] ${
                        voted
                          ? 'bg-[#EFF6FF] text-[#1D4ED8] cursor-default'
                          : 'bg-white border border-[#CBD5E1] text-[#111827] hover:bg-[#F1F5F9] active:scale-[0.98]'
                      }`}
                    >
                      {isVoting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                      ) : voted ? (
                        <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <ThumbsUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{voted ? 'Voted' : 'Me too'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{issue.voteCount}</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectIssue(issue.id);
                      }}
                      className="min-h-[44px] px-2.5 text-xs font-medium text-[#374151] hover:text-[#111827] inline-flex items-center gap-0.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8]"
                    >
                      Details
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {hasMore ? (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={() => void fetchPage(issues.length, true)}
                disabled={loadingMore}
                className="min-h-[48px] px-6 rounded-xl bg-white border border-[#CBD5E1] text-sm font-semibold text-[#111827] hover:bg-[#F1F5F9] disabled:opacity-60 inline-flex items-center gap-2 transition"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Loading more…
                  </>
                ) : (
                  `Load ${Math.min(PAGE_SIZE, Math.max(total - issues.length, 0))} more`
                )}
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
