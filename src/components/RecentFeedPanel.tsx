import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { SEVERITY_LABELS, type IssueRecord } from '../shared/constants.ts';
import { IssueThumbnail } from './IssueThumbnail.tsx';

interface RecentFeedPanelProps {
  issues: IssueRecord[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelectIssue: (issueId: string) => void;
}

function formatStatusLabel(status: string): string {
  if (status === 'in_progress') return 'In Progress';
  if (status === 'fixed') return 'Fixed';
  return 'Open';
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

export function RecentFeedPanel({
  issues,
  loading,
  error,
  onRetry,
  onSelectIssue,
}: RecentFeedPanelProps) {
  return (
    <aside className="space-y-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-[#111827]">Recent campus reports</h2>
        <span className="text-xs font-mono tabular-nums text-[#64748B]">
          {issues.length} loaded
        </span>
      </div>

      {loading ? (
        <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 flex items-center justify-center gap-2 text-sm text-[#64748B]">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          Loading latest reports…
        </div>
      ) : error ? (
        <div className="bg-white border border-[#FECACA] rounded-2xl p-5 text-sm text-[#991B1B]">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-medium">Could not load recent reports</p>
              <p className="text-xs text-[#7F1D1D] mt-0.5">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 min-h-[44px] px-4 rounded-xl border border-[#CBD5E1] bg-white text-[#111827] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#F8FAFC]"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Try again
          </button>
        </div>
      ) : issues.length === 0 ? (
        <div className="bg-white border border-[#E5E7EB] rounded-2xl p-6 text-center">
          <p className="text-sm font-medium text-[#334155]">No reports submitted yet</p>
          <p className="text-xs text-[#64748B] mt-1">
            Submit your first campus issue on the left to see it stored live.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E5E7EB] rounded-2xl divide-y divide-[#E5E7EB] overflow-hidden">
          {issues.slice(0, 6).map((issue, idx) => {
            const sev = SEVERITY_LABELS[issue.severity] ?? SEVERITY_LABELS[3];
            return (
              <button
                key={issue.id}
                type="button"
                onClick={() => onSelectIssue(issue.id)}
                className="w-full text-left flex gap-3.5 p-3.5 hover:bg-[#F8FAFC] transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#1D4ED8]"
              >
                <IssueThumbnail
                  src={issue.photoUrl}
                  alt={issue.title}
                  category={issue.category}
                  className="w-20 h-20 rounded-lg shrink-0"
                  eager={idx < 2}
                />
                <div className="min-w-0 flex-1 flex flex-col justify-between py-0.5">
                  <div>
                    <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-x-1.5">
                      <span>{issue.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        S{issue.severity} {sev.label}
                      </span>
                    </p>
                    <h3 className="text-sm font-semibold text-[#111827] leading-snug mt-0.5 line-clamp-2">
                      {issue.title}
                    </h3>
                  </div>
                  <p className="text-xs text-[#64748B] mt-1.5 flex items-center gap-x-1.5 truncate">
                    <span className="font-medium text-[#334155]">
                      {formatStatusLabel(issue.status)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatRelativeTime(issue.createdAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{issue.location}</span>
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <p className="text-xs text-[#64748B] leading-relaxed">
        Tap any report to view its status timeline and “Me too” count. Staff Fix Check opens in
        Phase 3.
      </p>
    </aside>
  );
}
