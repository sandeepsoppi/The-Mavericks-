import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Clock,
  Loader2,
  MapPin,
  RefreshCw,
  ThumbsUp,
} from 'lucide-react';
import {
  SEVERITY_LABELS,
  type IssueDetailRecord,
  type IssueStatus,
} from '../shared/constants.ts';
import { getOrCreateDeviceId } from '../lib/deviceId.ts';
import { IssueThumbnail } from './IssueThumbnail.tsx';

interface IssueDetailViewProps {
  issueId: string;
  onBack: () => void;
  onVoteChanged: () => void;
}

function formatStatusLabel(status: IssueStatus): string {
  if (status === 'in_progress') return 'In Progress';
  if (status === 'fixed') return 'Fixed';
  return 'Open';
}

function formatTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function IssueDetailView({ issueId, onBack, onVoteChanged }: IssueDetailViewProps) {
  const [issue, setIssue] = useState<IssueDetailRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [voting, setVoting] = useState(false);
  const [voteFeedback, setVoteFeedback] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const deviceId = getOrCreateDeviceId();
      const res = await fetch(
        `/api/issues/${encodeURIComponent(issueId)}?deviceId=${encodeURIComponent(deviceId)}`,
      );
      const data = (await res.json().catch(() => ({}))) as {
        issue?: IssueDetailRecord;
        error?: string;
      };
      if (!res.ok || !data.issue) {
        throw new Error(data.error ?? 'Could not load issue details.');
      }
      setIssue(data.issue);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load issue.');
    } finally {
      setLoading(false);
    }
  }, [issueId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function handleVote() {
    if (!issue || voting || issue.hasVoted) return;
    setVoting(true);
    setVoteFeedback(null);
    try {
      const res = await fetch(`/api/issues/${encodeURIComponent(issue.id)}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId: getOrCreateDeviceId() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        voteCount?: number;
        alreadyVoted?: boolean;
        error?: string;
      };

      if (res.status === 409 && data.alreadyVoted) {
        setIssue((prev) =>
          prev
            ? {
                ...prev,
                hasVoted: true,
                voteCount: typeof data.voteCount === 'number' ? data.voteCount : prev.voteCount,
              }
            : prev,
        );
        setVoteFeedback('Already voted on this issue from this device.');
        onVoteChanged();
        return;
      }

      if (!res.ok) {
        setVoteFeedback(data.error ?? 'Could not record vote. Please try again.');
        return;
      }

      setIssue((prev) =>
        prev
          ? {
              ...prev,
              hasVoted: true,
              voteCount: typeof data.voteCount === 'number' ? data.voteCount : prev.voteCount + 1,
            }
          : prev,
      );
      setVoteFeedback('Vote recorded — thank you.');
      onVoteChanged();
    } catch {
      setVoteFeedback('Network error while recording vote.');
    } finally {
      setVoting(false);
    }
  }

  return (
    <section className="space-y-5 max-w-4xl mx-auto">
      <button
        type="button"
        onClick={onBack}
        className="min-h-[44px] px-3 -ml-3 text-sm font-medium text-[#374151] hover:text-[#111827] inline-flex items-center gap-1.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        Back to issues
      </button>

      {loading ? (
        <div className="bg-white border border-[#E5E7EB] rounded-2xl p-8 flex items-center justify-center gap-2 text-sm text-[#64748B]">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          Loading issue details…
        </div>
      ) : error || !issue ? (
        <div className="bg-white border border-[#FECACA] rounded-2xl p-6 text-center">
          <AlertCircle className="w-6 h-6 text-[#B91C1C] mx-auto mb-2" aria-hidden="true" />
          <h2 className="text-base font-semibold text-[#111827]">Could not load issue</h2>
          <p className="text-sm text-[#64748B] mt-1">{error ?? 'Issue not found.'}</p>
          <button
            type="button"
            onClick={() => void loadDetail()}
            className="mt-4 min-h-[44px] px-4 rounded-xl bg-[#111827] text-white text-sm font-medium inline-flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Try again
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.85fr)] gap-6 items-start">
          <article className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden">
            {issue.afterPhotoUrl ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 border-b border-[#E5E7EB]">
                <div className="relative aspect-[4/3] bg-[#EEF1F4]">
                  <IssueThumbnail
                    src={issue.photoUrl}
                    alt={`Before: ${issue.title}`}
                    category={issue.category}
                    location={issue.location}
                    className="w-full h-full"
                    eager
                  />
                  <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/70 text-white text-[11px] font-medium">
                    Before
                  </span>
                </div>
                <div className="relative aspect-[4/3] bg-[#EEF1F4] border-t sm:border-t-0 sm:border-l border-[#E5E7EB]">
                  <IssueThumbnail
                    src={issue.afterPhotoUrl}
                    alt={`After: ${issue.title}`}
                    category={issue.category}
                    location={issue.location}
                    className="w-full h-full"
                    eager
                  />
                  <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/70 text-white text-[11px] font-medium">
                    After
                  </span>
                </div>
              </div>
            ) : (
              <div className="aspect-[4/3] w-full bg-[#EEF1F4]">
                <IssueThumbnail
                  src={issue.photoUrl}
                  alt={issue.title}
                  category={issue.category}
                  location={issue.location}
                  className="w-full h-full"
                  eager
                />
              </div>
            )}

            <div className="p-5 sm:p-6 space-y-4">
              {issue.aiFixCheck ? (
                <div className="rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] px-3.5 py-2.5 text-xs text-[#334155]">
                  <span className="font-semibold">
                    AI fix check (advisory):{' '}
                    {issue.aiFixCheck.fixed ? 'Appears fixed' : 'Not confirmed fixed'} ·{' '}
                    {issue.aiFixCheck.confidence}%
                  </span>
                  <span className="block text-[#4B5563] mt-0.5">{issue.aiFixCheck.reason}</span>
                </div>
              ) : null}
              <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold text-[#1D4ED8]">
                  {formatStatusLabel(issue.status)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-medium text-[#111827]">
                  Severity {issue.severity}/5 ({SEVERITY_LABELS[issue.severity]?.label})
                </span>
                <span aria-hidden="true">·</span>
                <span>{issue.category}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Ref {issue.id.slice(0, 8).toUpperCase()}
                </span>
              </p>

              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#111827] text-balance">
                {issue.title}
              </h1>

              <p className="text-sm sm:text-base text-[#374151] leading-relaxed">
                {issue.complaint}
              </p>

              {issue.note ? (
                <div className="border-t border-[#E5E7EB] pt-3">
                  <p className="text-xs font-medium text-[#64748B]">Reporter note</p>
                  <p className="text-sm text-[#1F2937] mt-0.5">{issue.note}</p>
                </div>
              ) : null}

              <dl className="border-t border-[#E5E7EB] pt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-[#64748B]">Location</dt>
                  <dd className="font-medium text-[#111827] mt-0.5 flex items-start gap-1.5">
                    <MapPin className="w-4 h-4 text-[#64748B] shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{issue.location}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#64748B]">Assigned department</dt>
                  <dd className="font-medium text-[#111827] mt-0.5">{issue.department}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#64748B]">Reported</dt>
                  <dd className="font-mono tabular-nums text-[#334155] mt-0.5 text-xs sm:text-sm">
                    {formatTimestamp(issue.createdAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#64748B]">Triage</dt>
                  <dd className="font-mono tabular-nums text-[#334155] mt-0.5 text-xs sm:text-sm">
                    {issue.aiTriaged
                      ? `AI draft${issue.aiDurationMs ? ` · ${(issue.aiDurationMs / 1000).toFixed(1)}s` : ''}`
                      : 'Manual entry'}
                  </dd>
                </div>
              </dl>

              <div className="border-t border-[#E5E7EB] pt-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleVote()}
                  disabled={voting || Boolean(issue.hasVoted)}
                  aria-pressed={Boolean(issue.hasVoted)}
                  className={`min-h-[48px] px-5 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                    issue.hasVoted
                      ? 'bg-[#EFF6FF] text-[#1D4ED8] cursor-default'
                      : 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF] active:scale-[0.99]'
                  }`}
                >
                  {voting ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : issue.hasVoted ? (
                    <Check className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <ThumbsUp className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{issue.hasVoted ? 'Voted “Me too”' : 'Me too'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{issue.voteCount}</span>
                </button>
                {voteFeedback ? (
                  <p role="status" className="text-xs text-[#475569]">
                    {voteFeedback}
                  </p>
                ) : (
                  <p className="text-xs text-[#64748B]">One vote per device, enforced in database.</p>
                )}
              </div>
            </div>
          </article>

          <aside className="bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6">
            <h2 className="text-base font-semibold text-[#111827] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#475569]" aria-hidden="true" />
              Status timeline
            </h2>
            <p className="text-xs text-[#64748B] mt-1">
              {issue.history.length} {issue.history.length === 1 ? 'update' : 'updates'} recorded
            </p>

            {issue.history.length === 0 ? (
              <p className="text-sm text-[#64748B] mt-4">No status updates recorded yet.</p>
            ) : (
              <ol className="mt-5 divide-y divide-[#E5E7EB]">
                {issue.history.map((entry) => (
                  <li key={entry.id} className="py-3.5 first:pt-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-semibold text-[#111827]">
                        {entry.fromStatus
                          ? `${formatStatusLabel(entry.fromStatus)} → ${formatStatusLabel(entry.toStatus)}`
                          : `Reported · ${formatStatusLabel(entry.toStatus)}`}
                      </p>
                      <span className="text-xs font-mono tabular-nums text-[#64748B] shrink-0">
                        {formatTimestamp(entry.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-[#64748B] mt-0.5 capitalize">{entry.changedBy}</p>
                    {entry.note ? (
                      <p className="text-sm text-[#374151] mt-1">{entry.note}</p>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
