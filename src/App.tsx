import { useCallback, useEffect, useState } from 'react';
import { Camera, ClipboardList, ShieldCheck } from 'lucide-react';
import type { IssueRecord } from './shared/constants.ts';
import { getOrCreateDeviceId } from './lib/deviceId.ts';
import { ReportFlow } from './components/ReportFlow.tsx';
import { RecentFeedPanel } from './components/RecentFeedPanel.tsx';
import { BoardView } from './components/BoardView.tsx';
import { IssueDetailView } from './components/IssueDetailView.tsx';
import { StaffPanel } from './components/StaffPanel.tsx';

type ActiveTab = 'report' | 'board' | 'staff';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('board');
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [previousTab, setPreviousTab] = useState<ActiveTab>('board');
  const [boardRefreshToken, setBoardRefreshToken] = useState(0);

  const [recentIssues, setRecentIssues] = useState<IssueRecord[]>([]);
  const [loadingIssues, setLoadingIssues] = useState(true);
  const [issuesError, setIssuesError] = useState<string | null>(null);

  const loadRecentIssues = useCallback(async () => {
    setLoadingIssues(true);
    setIssuesError(null);
    try {
      const deviceId = getOrCreateDeviceId();
      const res = await fetch(
        `/api/issues?limit=12&sort=newest&deviceId=${encodeURIComponent(deviceId)}`,
      );
      const data = (await res.json().catch(() => ({}))) as {
        issues?: IssueRecord[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.issues)) {
        throw new Error(data.error ?? 'Failed to load issues.');
      }
      setRecentIssues(data.issues);
    } catch (err: unknown) {
      setIssuesError(err instanceof Error ? err.message : 'Unable to reach server.');
    } finally {
      setLoadingIssues(false);
    }
  }, []);

  useEffect(() => {
    void loadRecentIssues();
  }, [loadRecentIssues]);

  function openTab(tab: ActiveTab) {
    setSelectedIssueId(null);
    setActiveTab(tab);
  }

  function openIssueDetail(issueId: string, fromTab: ActiveTab) {
    setPreviousTab(fromTab);
    setSelectedIssueId(issueId);
  }

  function handleIssueSubmitted(newIssue: IssueRecord) {
    setRecentIssues((prev) => [newIssue, ...prev.filter((item) => item.id !== newIssue.id)]);
    setBoardRefreshToken((n) => n + 1);
  }

  function handleVoteChanged() {
    setBoardRefreshToken((n) => n + 1);
    void loadRecentIssues();
  }

  return (
    <div className="min-h-screen bg-[#F6F7F8] text-[#111827] flex flex-col">
      {/* Slim sticky header (48px mobile to honor <=15% sticky surface cap) */}
      <header className="sticky top-0 z-30 h-12 md:h-14 bg-white/95 backdrop-blur border-b border-[#E5E7EB]">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              openTab('board');
            }}
            className="font-display text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0"
          >
            SnapFix
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => openTab('report')}
              className={`min-h-[44px] whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                activeTab === 'report' && !selectedIssueId
                  ? 'border-[#1D4ED8] text-[#111827]'
                  : 'border-transparent text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              Report
            </button>
            <button
              type="button"
              onClick={() => openTab('board')}
              className={`min-h-[44px] whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                activeTab === 'board' && !selectedIssueId
                  ? 'border-[#1D4ED8] text-[#111827]'
                  : 'border-transparent text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              Board
            </button>
            <button
              type="button"
              onClick={() => openTab('staff')}
              className={`min-h-[44px] whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                activeTab === 'staff' && !selectedIssueId
                  ? 'border-[#1D4ED8] text-[#111827]'
                  : 'border-transparent text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              Staff
            </button>
          </nav>

          <button
            type="button"
            onClick={() => openTab('report')}
            className="min-h-[36px] md:min-h-[40px] px-3.5 md:px-4 rounded-lg bg-[#111827] text-white text-xs font-medium hover:bg-[#1F2937] transition whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
          >
            New Report
          </button>
        </div>
      </header>

      <main id="top" className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 md:py-8 pb-20 md:pb-12">
        {selectedIssueId ? (
          <IssueDetailView
            issueId={selectedIssueId}
            onBack={() => {
              setSelectedIssueId(null);
              setActiveTab(previousTab);
            }}
            onVoteChanged={handleVoteChanged}
          />
        ) : activeTab === 'report' ? (
          <>
            <div className="mb-6 md:mb-8 max-w-2xl">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111827] text-balance">
                Spot something broken? Snap it and route it fast.
              </h1>
              <p className="text-sm sm:text-base text-[#4B5563] mt-1.5 leading-relaxed">
                Photos are compressed in your browser before upload, drafted by AI triage, and
                saved straight to campus maintenance.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] gap-6 lg:gap-8 items-start">
              <ReportFlow onIssueSubmitted={handleIssueSubmitted} />
              <RecentFeedPanel
                issues={recentIssues}
                loading={loadingIssues}
                error={issuesError}
                onRetry={loadRecentIssues}
                onSelectIssue={(id) => openIssueDetail(id, 'report')}
              />
            </div>
          </>
        ) : activeTab === 'board' ? (
          <BoardView
            onSelectIssue={(id) => openIssueDetail(id, 'board')}
            refreshToken={boardRefreshToken}
          />
        ) : (
          <StaffPanel
            onIssueUpdated={() => {
              setBoardRefreshToken((n) => n + 1);
              void loadRecentIssues();
            }}
            onSelectIssueDetail={(id) => openIssueDetail(id, 'staff')}
          />
        )}
      </main>

      {/* Mobile bottom tab bar (48px height, >=44px tap targets) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-12 bg-white/95 backdrop-blur border-t border-[#E5E7EB] grid grid-cols-3"
      >
        <button
          type="button"
          onClick={() => openTab('report')}
          className={`flex items-center justify-center gap-1.5 text-xs font-medium min-h-[48px] ${
            activeTab === 'report' && !selectedIssueId ? 'text-[#1D4ED8]' : 'text-[#4B5563]'
          }`}
        >
          <Camera className="w-4 h-4" aria-hidden="true" />
          Report
        </button>
        <button
          type="button"
          onClick={() => openTab('board')}
          className={`flex items-center justify-center gap-1.5 text-xs font-medium min-h-[48px] ${
            activeTab === 'board' && !selectedIssueId ? 'text-[#1D4ED8]' : 'text-[#4B5563]'
          }`}
        >
          <ClipboardList className="w-4 h-4" aria-hidden="true" />
          Board
        </button>
        <button
          type="button"
          onClick={() => openTab('staff')}
          className={`flex items-center justify-center gap-1.5 text-xs font-medium min-h-[48px] ${
            activeTab === 'staff' && !selectedIssueId ? 'text-[#1D4ED8]' : 'text-[#4B5563]'
          }`}
        >
          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          Staff
        </button>
      </nav>
    </div>
  );
}
