import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  SEVERITY_LABELS,
  type AiFixCheckResult,
  type IssueRecord,
  type IssueStatus,
} from '../shared/constants.ts';
import {
  compressIssuePhoto,
  formatBytes,
  type CompressedPhotoResult,
} from '../lib/imageCompression.ts';
import { IssueThumbnail } from './IssueThumbnail.tsx';

interface StaffPanelProps {
  onIssueUpdated: () => void;
  onSelectIssueDetail: (issueId: string) => void;
}

function formatStatusLabel(status: IssueStatus): string {
  if (status === 'in_progress') return 'In Progress';
  if (status === 'fixed') return 'Fixed';
  return 'Open';
}

function getStatusColor(status: IssueStatus): string {
  if (status === 'fixed') return 'text-[#15803D]';
  if (status === 'in_progress') return 'text-[#B45309]';
  return 'text-[#1D4ED8]';
}

export function StaffPanel({ onIssueUpdated, onSelectIssueDetail }: StaffPanelProps) {
  // Keep staff Bearer token strictly in React memory (never localStorage/sessionStorage).
  const [staffToken, setStaffToken] = useState<string | null>(null);
  const [checkingConfig, setCheckingConfig] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [issues, setIssues] = useState<IssueRecord[]>([]);
  const [loadingIssues, setLoadingIssues] = useState(false);
  const [issuesError, setIssuesError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | IssueStatus>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [nextStatus, setNextStatus] = useState<IssueStatus>('in_progress');
  const [statusNote, setStatusNote] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const afterFileRef = useRef<HTMLInputElement>(null);
  const afterCamRef = useRef<HTMLInputElement>(null);
  const [afterPhoto, setAfterPhoto] = useState<CompressedPhotoResult | null>(null);
  const [compressingAfter, setCompressingAfter] = useState(false);
  const [afterPhotoError, setAfterPhotoError] = useState<string | null>(null);

  const [checkingFix, setCheckingFix] = useState(false);
  const [checkElapsed, setCheckElapsed] = useState(0);
  const [decisionNote, setDecisionNote] = useState('');
  const [deciding, setDeciding] = useState(false);

  const [actionMessage, setActionMessage] = useState<{
    kind: 'ok' | 'error' | 'info';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!checkingFix) {
      setCheckElapsed(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => setCheckElapsed((Date.now() - start) / 1000), 100);
    return () => window.clearInterval(timer);
  }, [checkingFix]);

  const checkPasscodeStatus = useCallback(async () => {
    setCheckingConfig(true);
    setConfigError(null);
    try {
      const res = await fetch('/api/staff/status');
      const data = (await res.json().catch(() => ({}))) as {
        configured?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Could not check staff passcode status.');
      }
      setSetupRequired(!data.configured);
    } catch (err: unknown) {
      setConfigError(err instanceof Error ? err.message : 'Unable to reach server.');
    } finally {
      setCheckingConfig(false);
    }
  }, []);

  useEffect(() => {
    void checkPasscodeStatus();
  }, [checkPasscodeStatus]);

  const loadQueue = useCallback(async () => {
    setLoadingIssues(true);
    setIssuesError(null);
    try {
      const res = await fetch('/api/issues?limit=50&sort=severity');
      const data = (await res.json().catch(() => ({}))) as {
        issues?: IssueRecord[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.issues)) {
        throw new Error(data.error ?? 'Could not load staff queue.');
      }
      setIssues(data.issues);
      setSelectedId((prev) => {
        if (prev && data.issues!.some((i) => i.id === prev)) return prev;
        return data.issues![0]?.id ?? null;
      });
    } catch (err: unknown) {
      setIssuesError(err instanceof Error ? err.message : 'Unable to load queue.');
    } finally {
      setLoadingIssues(false);
    }
  }, []);

  useEffect(() => {
    if (staffToken) {
      void loadQueue();
    }
  }, [staffToken, loadQueue]);

  const selectedIssue = issues.find((item) => item.id === selectedId) ?? null;

  useEffect(() => {
    if (!selectedIssue) return;
    setNextStatus(selectedIssue.status);
    setStatusNote('');
    setDecisionNote('');
    setAfterPhoto(null);
    setAfterPhotoError(null);
    setActionMessage(null);
  }, [selectedIssue?.id]);

  function handleSessionExpired() {
    setStaffToken(null);
    setAuthError('Your staff session expired. Please sign in again.');
  }

  async function handleSetupSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (authBusy) return;
    if (passcode.length < 6) {
      setAuthError('Choose a passcode with at least 6 characters.');
      return;
    }
    if (passcode !== confirmPasscode) {
      setAuthError('Passcodes do not match.');
      return;
    }

    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/staff/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setAuthError(data.error ?? 'Could not save passcode.');
        if (res.status === 409) {
          setSetupRequired(false);
        }
        return;
      }
      setStaffToken(data.token);
      setSetupRequired(false);
      setPasscode('');
      setConfirmPasscode('');
    } catch {
      setAuthError('Network error while setting up passcode.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (authBusy) return;
    if (!passcode) {
      setAuthError('Enter the staff passcode.');
      return;
    }

    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/staff/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        setupRequired?: boolean;
        error?: string;
      };
      if (!res.ok || !data.token) {
        if (data.setupRequired) {
          setSetupRequired(true);
        }
        setAuthError(data.error ?? 'Incorrect staff passcode.');
        return;
      }
      setStaffToken(data.token);
      setPasscode('');
    } catch {
      setAuthError('Network error while verifying passcode.');
    } finally {
      setAuthBusy(false);
    }
  }

  function replaceIssueInList(updated: IssueRecord) {
    setIssues((prev) => prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)));
    onIssueUpdated();
  }

  async function handleUpdateStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedIssue || !staffToken || updatingStatus) return;

    setUpdatingStatus(true);
    setActionMessage(null);
    try {
      const res = await fetch(
        `/api/staff/issues/${encodeURIComponent(selectedIssue.id)}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffToken}`,
          },
          body: JSON.stringify({
            status: nextStatus,
            note: statusNote.trim(),
          }),
        },
      );
      if (res.status === 401) {
        handleSessionExpired();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        issue?: IssueRecord;
        error?: string;
      };
      if (!res.ok || !data.issue) {
        setActionMessage({ kind: 'error', text: data.error ?? 'Could not update status.' });
        return;
      }
      replaceIssueInList(data.issue);
      setStatusNote('');
      setActionMessage({
        kind: 'ok',
        text: `Status updated to ${formatStatusLabel(data.issue.status)}.`,
      });
    } catch {
      setActionMessage({ kind: 'error', text: 'Network error while updating status.' });
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleAfterFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setAfterPhotoError(null);
    setCompressingAfter(true);
    try {
      const compressed = await compressIssuePhoto(file);
      setAfterPhoto(compressed);
    } catch (err: unknown) {
      setAfterPhoto(null);
      setAfterPhotoError(err instanceof Error ? err.message : 'Unable to process after photo.');
    } finally {
      setCompressingAfter(false);
    }
  }

  async function handleRunFixCheck() {
    if (!selectedIssue || !staffToken || !afterPhoto || checkingFix) return;

    setCheckingFix(true);
    setActionMessage(null);
    setAfterPhotoError(null);

    const start = performance.now();
    try {
      const res = await fetch(
        `/api/staff/issues/${encodeURIComponent(selectedIssue.id)}/fix-check`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffToken}`,
          },
          body: JSON.stringify({
            afterImageBase64: afterPhoto.base64,
            afterMimeType: afterPhoto.mimeType,
            afterPhotoDataUrl: afterPhoto.dataUrl,
          }),
        },
      );
      if (res.status === 401) {
        handleSessionExpired();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        issue?: IssueRecord;
        fixCheck?: AiFixCheckResult;
        durationMs?: number;
        error?: string;
      };

      const elapsed = Math.round(performance.now() - start);
      if (!res.ok) {
        console.warn(`[SnapFix client] Fix check failed after ${elapsed}ms:`, data.error);
        if (data.issue) {
          replaceIssueInList(data.issue);
        }
        setActionMessage({
          kind: 'error',
          text: data.error ?? 'AI fix check failed. You can still confirm or reject manually.',
        });
        return;
      }

      console.info(
        `[SnapFix client] AI fix check completed in ${data.durationMs ?? elapsed}ms (fixed=${data.fixCheck?.fixed}, confidence=${data.fixCheck?.confidence}).`,
      );
      if (data.issue) {
        replaceIssueInList(data.issue);
      }
      setActionMessage({
        kind: 'info',
        text: 'AI review complete. Choose Confirm fix or Reject fix below — status is unchanged until you decide.',
      });
    } catch {
      setActionMessage({
        kind: 'error',
        text: 'Network error during AI fix check. You can still confirm or reject manually.',
      });
    } finally {
      setCheckingFix(false);
    }
  }

  async function handleStaffDecision(decision: 'confirm' | 'reject') {
    if (!selectedIssue || !staffToken || deciding) return;
    setDeciding(true);
    setActionMessage(null);
    try {
      const res = await fetch(
        `/api/staff/issues/${encodeURIComponent(selectedIssue.id)}/decision`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffToken}`,
          },
          body: JSON.stringify({
            decision,
            note: decisionNote.trim(),
          }),
        },
      );
      if (res.status === 401) {
        handleSessionExpired();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        issue?: IssueRecord;
        error?: string;
      };
      if (!res.ok || !data.issue) {
        setActionMessage({ kind: 'error', text: data.error ?? 'Could not save decision.' });
        return;
      }
      replaceIssueInList(data.issue);
      setNextStatus(data.issue.status);
      setDecisionNote('');
      setAfterPhoto(null);
      setActionMessage({
        kind: 'ok',
        text:
          decision === 'confirm'
            ? 'Fix confirmed — issue marked Fixed.'
            : 'Fix rejected — issue remains In Progress.',
      });
    } catch {
      setActionMessage({ kind: 'error', text: 'Network error while saving decision.' });
    } finally {
      setDeciding(false);
    }
  }

  if (!staffToken) {
    return (
      <section className="max-w-md mx-auto bg-white border border-[#E5E7EB] rounded-2xl p-6 sm:p-8">
        <div className="flex items-center gap-2.5 mb-2">
          <Lock className="w-5 h-5 text-[#111827]" aria-hidden="true" />
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#111827]">
            {setupRequired ? 'Create staff passcode' : 'Staff sign in'}
          </h1>
        </div>

        {checkingConfig ? (
          <div className="py-6 flex items-center gap-2 text-sm text-[#64748B]">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            Checking server configuration…
          </div>
        ) : configError ? (
          <div className="mt-3 space-y-3">
            <p role="alert" className="text-sm text-[#991B1B]">
              {configError}
            </p>
            <button
              type="button"
              onClick={() => void checkPasscodeStatus()}
              className="min-h-[44px] px-4 rounded-xl border border-[#CBD5E1] text-sm font-medium inline-flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : setupRequired ? (
          <form onSubmit={handleSetupSubmit} className="space-y-4 mt-2" noValidate>
            <p className="text-sm text-[#4B5563] leading-relaxed">
              No <span className="font-mono text-xs">STAFF_PASSCODE</span> secret is set yet. Choose
              an initial passcode (hashed on the server) to unlock maintenance controls. You can
              override it anytime via <span className="font-mono text-xs">STAFF_PASSCODE</span>.
            </p>

            <div>
              <label
                htmlFor="staff-setup-pass"
                className="block text-sm font-medium text-[#111827] mb-1.5"
              >
                New staff passcode
              </label>
              <input
                id="staff-setup-pass"
                type="password"
                autoComplete="new-password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Minimum 6 characters"
                disabled={authBusy}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
              />
            </div>

            <div>
              <label
                htmlFor="staff-setup-confirm"
                className="block text-sm font-medium text-[#111827] mb-1.5"
              >
                Confirm passcode
              </label>
              <input
                id="staff-setup-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="Re-enter passcode"
                disabled={authBusy}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
              />
            </div>

            {authError ? (
              <p role="alert" className="text-sm text-[#B91C1C] flex items-start gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{authError}</span>
              </p>
            ) : null}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full min-h-[48px] rounded-xl bg-[#1D4ED8] text-white text-sm font-semibold hover:bg-[#1E40AF] disabled:bg-[#93C5FD] transition inline-flex items-center justify-center gap-2"
            >
              {authBusy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : null}
              Save passcode & continue
            </button>
          </form>
        ) : (
          <form onSubmit={handleLoginSubmit} className="space-y-4 mt-2" noValidate>
            <p className="text-sm text-[#4B5563]">
              Passcode is verified on the server. Enter it to update statuses, upload after photos,
              and confirm or reject repairs.
            </p>

            <div>
              <label
                htmlFor="staff-login-pass"
                className="block text-sm font-medium text-[#111827] mb-1.5"
              >
                Staff passcode
              </label>
              <input
                id="staff-login-pass"
                type="password"
                autoComplete="current-password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter passcode"
                disabled={authBusy}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
              />
            </div>

            {authError ? (
              <p role="alert" className="text-sm text-[#B91C1C] flex items-start gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{authError}</span>
              </p>
            ) : null}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full min-h-[48px] rounded-xl bg-[#111827] text-white text-sm font-semibold hover:bg-[#1F2937] disabled:opacity-60 transition inline-flex items-center justify-center gap-2"
            >
              {authBusy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : null}
              Unlock staff panel
            </button>
          </form>
        )}
      </section>
    );
  }

  const counts = {
    open: issues.filter((i) => i.status === 'open').length,
    in_progress: issues.filter((i) => i.status === 'in_progress').length,
    fixed: issues.filter((i) => i.status === 'fixed').length,
  };
  const visibleIssues = filter === 'all' ? issues : issues.filter((i) => i.status === filter);
  const existingCheck = selectedIssue?.aiFixCheck ?? null;

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111827]">
            Maintenance queue & fix check
          </h1>
          <p className="text-sm text-[#4B5563] mt-1 font-mono tabular-nums">
            {counts.open} open · {counts.in_progress} in progress · {counts.fixed} fixed
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setStaffToken(null);
            setActionMessage(null);
          }}
          className="min-h-[44px] px-4 rounded-xl border border-[#CBD5E1] bg-white text-sm font-medium text-[#111827] hover:bg-[#F1F5F9] inline-flex items-center justify-center gap-2 shrink-0 self-start sm:self-auto"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          Sign out
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.25fr)] gap-6 items-start">
        {/* Left queue list */}
        <div className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden">
          <div className="p-3 border-b border-[#E5E7EB] flex items-center gap-1 overflow-x-auto">
            {(['all', 'open', 'in_progress', 'fixed'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`min-h-[44px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition ${
                  filter === tab
                    ? 'bg-[#111827] text-white'
                    : 'text-[#4B5563] hover:bg-[#F1F5F9]'
                }`}
              >
                {tab === 'all' ? 'All' : formatStatusLabel(tab)}
              </button>
            ))}
          </div>

          {loadingIssues ? (
            <div className="p-6 flex items-center justify-center gap-2 text-sm text-[#64748B]">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              Loading queue…
            </div>
          ) : issuesError ? (
            <div className="p-5 text-sm text-[#991B1B] space-y-2">
              <p>{issuesError}</p>
              <button
                type="button"
                onClick={() => void loadQueue()}
                className="min-h-[44px] px-3 rounded-lg border border-[#CBD5E1] text-[#111827] text-xs font-medium"
              >
                Retry
              </button>
            </div>
          ) : visibleIssues.length === 0 ? (
            <p className="p-6 text-sm text-[#64748B] text-center">No issues in this status.</p>
          ) : (
            <div className="divide-y divide-[#E5E7EB] max-h-[620px] overflow-y-auto">
              {visibleIssues.map((item) => {
                const active = item.id === selectedId;
                const sev = SEVERITY_LABELS[item.severity] ?? SEVERITY_LABELS[3];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left p-3.5 flex items-start gap-3 transition-colors ${
                      active ? 'bg-[#EFF6FF]' : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <IssueThumbnail
                      src={item.photoUrl}
                      alt={item.title}
                      category={item.category}
                      className="w-14 h-14 rounded-lg shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs flex flex-wrap items-center gap-x-1.5 text-[#64748B]">
                        <span className={`font-semibold ${getStatusColor(item.status)}`}>
                          {formatStatusLabel(item.status)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          S{item.severity} {sev.label}
                        </span>
                      </p>
                      <p className="text-sm font-semibold text-[#111827] line-clamp-1 mt-0.5">
                        {item.title}
                      </p>
                      <p className="text-xs text-[#64748B] truncate mt-0.5">{item.location}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right selected issue staff controls */}
        {!selectedIssue ? (
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-8 text-center text-sm text-[#64748B]">
            Select an issue from the queue to update status or verify a repair.
          </div>
        ) : (
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E7EB] pb-4">
              <div className="min-w-0">
                <p className="text-xs font-mono tabular-nums text-[#64748B]">
                  Ref {selectedIssue.id.slice(0, 8).toUpperCase()} · {selectedIssue.category} ·{' '}
                  {selectedIssue.department}
                </p>
                <h2 className="font-display text-xl font-bold text-[#111827] mt-1">
                  {selectedIssue.title}
                </h2>
                <p className="text-sm text-[#4B5563] mt-1">{selectedIssue.location}</p>
              </div>
              <button
                type="button"
                onClick={() => onSelectIssueDetail(selectedIssue.id)}
                className="min-h-[44px] px-3 text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0"
              >
                View public timeline
              </button>
            </div>

            {actionMessage ? (
              <div
                role="status"
                className={`rounded-xl px-4 py-3 text-sm border flex items-start gap-2 ${
                  actionMessage.kind === 'error'
                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                    : actionMessage.kind === 'ok'
                      ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                      : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E40AF]'
                }`}
              >
                {actionMessage.kind === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{actionMessage.text}</span>
              </div>
            ) : null}

            {/* 1. Direct status transition */}
            <form onSubmit={handleUpdateStatus} className="space-y-3">
              <h3 className="text-sm font-semibold text-[#111827]">1. Update status</h3>
              <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3">
                <select
                  aria-label="Issue status"
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as IssueStatus)}
                  disabled={updatingStatus}
                  className="min-h-[48px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#111827]"
                >
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="fixed">Fixed</option>
                </select>
                <input
                  type="text"
                  maxLength={300}
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  disabled={updatingStatus}
                  placeholder="Optional staff note for timeline"
                  className="min-h-[48px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#111827] placeholder:text-[#94A3B8]"
                />
              </div>
              <button
                type="submit"
                disabled={updatingStatus}
                className="min-h-[44px] px-4 rounded-xl bg-[#111827] text-white text-sm font-medium hover:bg-[#1F2937] disabled:opacity-60 inline-flex items-center gap-2"
              >
                {updatingStatus ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : null}
                Save status
              </button>
            </form>

            {/* 2. After-photo upload & AI fix check */}
            <div className="border-t border-[#E5E7EB] pt-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#111827] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
                  2. Fix check (after photo + staff confirmation)
                </h3>
                <p className="text-xs text-[#64748B] mt-1">
                  AI returns an advisory verdict only — it never closes an issue by itself.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <p className="text-xs font-medium text-[#64748B] mb-1.5">Before photo</p>
                  <div className="aspect-[4/3] rounded-xl overflow-hidden border border-[#E5E7EB]">
                    <IssueThumbnail
                      src={selectedIssue.photoUrl}
                      alt={`Before photo: ${selectedIssue.title}`}
                      category={selectedIssue.category}
                      className="w-full h-full"
                    />
                  </div>
                </div>
                <div>
                  <p className="text-xs font-medium text-[#64748B] mb-1.5">After photo</p>
                  {afterPhoto ? (
                    <div className="aspect-[4/3] rounded-xl overflow-hidden border border-[#E5E7EB] relative bg-[#EEF1F4]">
                      <img
                        src={afterPhoto.dataUrl}
                        alt="After repair preview"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : selectedIssue.afterPhotoUrl ? (
                    <div className="aspect-[4/3] rounded-xl overflow-hidden border border-[#E5E7EB]">
                      <IssueThumbnail
                        src={selectedIssue.afterPhotoUrl}
                        alt={`Saved after photo: ${selectedIssue.title}`}
                        category={selectedIssue.category}
                        className="w-full h-full"
                      />
                    </div>
                  ) : (
                    <div className="aspect-[4/3] rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] flex items-center justify-center p-4 text-center text-xs text-[#64748B]">
                      {compressingAfter ? 'Compressing photo…' : 'Upload after repair photo'}
                    </div>
                  )}
                </div>
              </div>

              <input
                ref={afterCamRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                onChange={handleAfterFile}
                className="sr-only"
                aria-label="Capture after repair photo"
              />
              <input
                ref={afterFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAfterFile}
                className="sr-only"
                aria-label="Upload after repair photo"
              />

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => afterCamRef.current?.click()}
                  disabled={compressingAfter || checkingFix}
                  className="min-h-[44px] px-4 rounded-xl border border-[#CBD5E1] bg-white text-xs sm:text-sm font-medium text-[#111827] hover:bg-[#F1F5F9] inline-flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4" aria-hidden="true" />
                  Take after photo
                </button>
                <button
                  type="button"
                  onClick={() => afterFileRef.current?.click()}
                  disabled={compressingAfter || checkingFix}
                  className="min-h-[44px] px-4 rounded-xl border border-[#CBD5E1] bg-white text-xs sm:text-sm font-medium text-[#111827] hover:bg-[#F1F5F9] inline-flex items-center gap-1.5"
                >
                  <ImagePlus className="w-4 h-4" aria-hidden="true" />
                  Choose image
                </button>
                {afterPhoto ? (
                  <span className="text-xs font-mono tabular-nums text-[#64748B]">
                    {formatBytes(afterPhoto.originalBytes)} → {formatBytes(afterPhoto.compressedBytes)}
                  </span>
                ) : null}
              </div>

              {afterPhotoError ? (
                <p role="alert" className="text-sm text-[#B91C1C]">
                  {afterPhotoError}
                </p>
              ) : null}

              <button
                type="button"
                onClick={() => void handleRunFixCheck()}
                disabled={!afterPhoto || checkingFix || compressingAfter}
                className="w-full sm:w-auto min-h-[48px] px-5 rounded-xl bg-[#1D4ED8] text-white text-sm font-semibold hover:bg-[#1E40AF] disabled:bg-[#93C5FD] disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 transition"
              >
                {checkingFix ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span className="font-mono tabular-nums">
                      Running AI fix check… {checkElapsed.toFixed(1)}s
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                    Run AI fix check
                  </>
                )}
              </button>

              {existingCheck ? (
                <div className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 space-y-1.5">
                  <p className="text-xs font-mono tabular-nums text-[#475569] flex flex-wrap items-center gap-x-2">
                    <span
                      className={`font-semibold ${
                        existingCheck.fixed ? 'text-[#15803D]' : 'text-[#B91C1C]'
                      }`}
                    >
                      AI verdict: {existingCheck.fixed ? 'Appears fixed' : 'Not confirmed fixed'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Confidence {existingCheck.confidence}%</span>
                    {existingCheck.durationMs ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{(existingCheck.durationMs / 1000).toFixed(1)}s</span>
                      </>
                    ) : null}
                  </p>
                  <p className="text-sm text-[#1F2937]">{existingCheck.reason}</p>
                </div>
              ) : null}

              <div className="border-t border-[#E5E7EB] pt-4 space-y-3">
                <label
                  htmlFor="decision-note"
                  className="block text-xs font-medium text-[#475569]"
                >
                  Staff decision note (optional)
                </label>
                <input
                  id="decision-note"
                  type="text"
                  maxLength={300}
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  disabled={deciding}
                  placeholder="e.g. Verified dry under sink after 10-minute test"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#111827] placeholder:text-[#94A3B8]"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => void handleStaffDecision('confirm')}
                    disabled={deciding}
                    className="min-h-[48px] px-4 rounded-xl bg-[#15803D] text-white text-sm font-semibold hover:bg-[#166534] disabled:opacity-60 inline-flex items-center justify-center gap-2 transition"
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    Confirm fix (mark Fixed)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStaffDecision('reject')}
                    disabled={deciding}
                    className="min-h-[48px] px-4 rounded-xl bg-white border border-[#FCA5A5] text-[#B91C1C] text-sm font-semibold hover:bg-[#FEF2F2] disabled:opacity-60 inline-flex items-center justify-center gap-2 transition"
                  >
                    <XCircle className="w-4 h-4" aria-hidden="true" />
                    Reject fix (keep In Progress)
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
