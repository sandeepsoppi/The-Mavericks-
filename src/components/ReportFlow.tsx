import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  RotateCcw,
  Send,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  CAMPUS_LOCATIONS,
  DEPARTMENTS,
  ISSUE_CATEGORIES,
  SEVERITY_LABELS,
  type IssueRecord,
  type TriageDraft,
} from '../shared/constants.ts';
import {
  compressIssuePhoto,
  formatBytes,
  type CompressedPhotoResult,
} from '../lib/imageCompression.ts';
import { getOrCreateDeviceId } from '../lib/deviceId.ts';

type ReportStep = 'capture' | 'review' | 'submitted';

interface ReportFlowProps {
  onIssueSubmitted: (issue: IssueRecord) => void;
}

export function ReportFlow({ onIssueSubmitted }: ReportFlowProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<ReportStep>('capture');
  const [photo, setPhoto] = useState<CompressedPhotoResult | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [location, setLocation] = useState<string>('');
  const [locationError, setLocationError] = useState<string | null>(null);
  const [note, setNote] = useState<string>('');

  const [analyzing, setAnalyzing] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiTriaged, setAiTriaged] = useState(false);
  const [aiDurationMs, setAiDurationMs] = useState<number | null>(null);

  const [draft, setDraft] = useState<TriageDraft>({
    category: 'Other',
    severity: 3,
    department: 'Building Maintenance',
    title: '',
    complaint: '',
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedIssue, setSubmittedIssue] = useState<IssueRecord | null>(null);

  useEffect(() => {
    if (!analyzing) {
      setElapsedSeconds(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSeconds((Date.now() - start) / 1000);
    }, 100);
    return () => window.clearInterval(timer);
  }, [analyzing]);

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPhotoError(null);
    setAiError(null);
    setCompressing(true);
    try {
      const compressed = await compressIssuePhoto(file);
      setPhoto(compressed);
    } catch (err: unknown) {
      setPhoto(null);
      setPhotoError(err instanceof Error ? err.message : 'Unable to process image file.');
    } finally {
      setCompressing(false);
    }
  }

  function clearPhoto() {
    setPhoto(null);
    setPhotoError(null);
    setAiError(null);
  }

  function validateCaptureInputs(): boolean {
    let valid = true;
    if (!photo) {
      setPhotoError('Attach a photo of the campus issue first.');
      valid = false;
    } else {
      setPhotoError(null);
    }
    if (!location) {
      setLocationError('Select the building or area where you spotted the issue.');
      valid = false;
    } else {
      setLocationError(null);
    }
    return valid;
  }

  async function handleAnalyzePhoto() {
    if (analyzing || compressing) return;
    if (!validateCaptureInputs() || !photo) return;

    setAiError(null);
    setFormError(null);
    setAnalyzing(true);
    const clientStart = performance.now();

    try {
      const response = await fetch('/api/triage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: photo.base64,
          mimeType: photo.mimeType,
          location,
          note: note.trim(),
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        triage?: TriageDraft;
        durationMs?: number;
        attempts?: number;
        error?: string;
      };

      const clientElapsedMs = Math.round(performance.now() - clientStart);
      const loggedMs = payload.durationMs ?? clientElapsedMs;

      if (!response.ok || !payload.triage) {
        console.warn(
          `[SnapFix client] AI triage fell back to manual after ${loggedMs}ms (attempts=${payload.attempts ?? 1}):`,
          payload.error,
        );
        setAiTriaged(false);
        setAiDurationMs(loggedMs);
        setAiError(
          payload.error ??
            'AI triage could not finish. Please complete the report details manually below.',
        );
        setStep('review');
        return;
      }

      console.info(
        `[SnapFix client] AI triage succeeded in ${loggedMs}ms (round-trip ${clientElapsedMs}ms, attempts=${payload.attempts ?? 1}).`,
      );
      setDraft({
        category: payload.triage.category,
        severity: payload.triage.severity,
        department: payload.triage.department,
        title: payload.triage.title,
        complaint: payload.triage.complaint,
      });
      setAiTriaged(true);
      setAiDurationMs(loggedMs);
      setStep('review');
    } catch (err: unknown) {
      const clientElapsedMs = Math.round(performance.now() - clientStart);
      console.warn(`[SnapFix client] AI triage network error after ${clientElapsedMs}ms:`, err);
      setAiTriaged(false);
      setAiDurationMs(clientElapsedMs);
      setAiError(
        'Network error while reaching AI triage. Please complete the report details manually below.',
      );
      setStep('review');
    } finally {
      setAnalyzing(false);
    }
  }

  function handleSkipToManual() {
    if (!validateCaptureInputs()) return;
    setAiError(null);
    setAiTriaged(false);
    setAiDurationMs(null);
    setStep('review');
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!photo || !location) {
      setFormError('Photo and location are required. Go back to add them.');
      return;
    }

    const trimmedTitle = draft.title.trim();
    const trimmedComplaint = draft.complaint.trim();

    if (trimmedTitle.length < 4) {
      setFormError('Enter a short title (at least 4 characters).');
      return;
    }
    if (trimmedComplaint.length < 8) {
      setFormError('Describe the issue in a bit more detail (at least 8 characters).');
      return;
    }

    setFormError(null);
    setSubmitting(true);

    try {
      const response = await fetch('/api/issues', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: trimmedTitle,
          complaint: trimmedComplaint,
          category: draft.category,
          severity: draft.severity,
          department: draft.department,
          location,
          note: note.trim(),
          photoUrl: photo.dataUrl,
          aiTriaged,
          aiDurationMs,
          deviceId: getOrCreateDeviceId(),
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        issue?: IssueRecord;
        error?: string;
      };

      if (!response.ok || !payload.issue) {
        setFormError(payload.error ?? 'Could not save your report. Please try again.');
        return;
      }

      setSubmittedIssue(payload.issue);
      setStep('submitted');
      onIssueSubmitted(payload.issue);
    } catch {
      setFormError('Connection error while submitting. Your draft is still safe—try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleReset() {
    setStep('capture');
    setPhoto(null);
    setPhotoError(null);
    setLocation('');
    setLocationError(null);
    setNote('');
    setAiError(null);
    setAiTriaged(false);
    setAiDurationMs(null);
    setFormError(null);
    setSubmittedIssue(null);
    setDraft({
      category: 'Other',
      severity: 3,
      department: 'Building Maintenance',
      title: '',
      complaint: '',
    });
  }

  if (step === 'submitted' && submittedIssue) {
    const severityInfo = SEVERITY_LABELS[submittedIssue.severity] ?? SEVERITY_LABELS[3];
    return (
      <section className="bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="w-6 h-6 text-[#15803D] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="text-xs font-mono tabular-nums text-[#64748B]">
              Report saved · Ref {submittedIssue.id.slice(0, 8).toUpperCase()}
            </p>
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#111827] mt-1">
              Issue submitted to campus facilities
            </h2>
            <p className="text-sm text-[#4B5563] mt-1">
              Routed to {submittedIssue.department}. Its current status is Open.
            </p>
          </div>
        </div>

        <div className="mt-5 border-t border-[#E5E7EB] pt-5 grid sm:grid-cols-[180px_1fr] gap-4">
          <img
            src={submittedIssue.photoUrl}
            alt={submittedIssue.title}
            className="w-full h-36 sm:h-32 object-cover rounded-xl bg-[#EEF1F4]"
          />
          <div className="min-w-0">
            <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>{submittedIssue.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Severity {submittedIssue.severity}/5 ({severityInfo.label})
              </span>
              {submittedIssue.aiDurationMs ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {submittedIssue.aiTriaged ? 'AI' : 'Attempted'}{' '}
                    {(submittedIssue.aiDurationMs / 1000).toFixed(1)}s
                  </span>
                </>
              ) : null}
            </p>
            <h3 className="text-base font-semibold text-[#111827] mt-1.5">
              {submittedIssue.title}
            </h3>
            <p className="text-sm text-[#374151] mt-1">{submittedIssue.complaint}</p>
            <p className="text-xs text-[#64748B] mt-2">{submittedIssue.location}</p>
          </div>
        </div>

        <div className="mt-6 flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[48px] px-5 rounded-xl bg-[#1D4ED8] text-white text-sm font-semibold hover:bg-[#1E40AF] active:scale-[0.99] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            Report another issue
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6">
      <div className="flex items-center justify-between gap-4 border-b border-[#E5E7EB] pb-4 mb-5">
        <div>
          <p className="text-xs font-medium text-[#64748B]">
            {step === 'capture' ? 'Step 1 of 2 · Photo & location' : 'Step 2 of 2 · Review & submit'}
          </p>
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#111827] mt-0.5 text-balance">
            {step === 'capture' ? 'Report a campus issue' : 'Confirm report details'}
          </h2>
        </div>
        {step === 'review' ? (
          <button
            type="button"
            onClick={() => setStep('capture')}
            disabled={submitting}
            className="min-h-[44px] px-3 text-sm font-medium text-[#374151] hover:text-[#111827] underline underline-offset-4 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
          >
            Edit photo
          </button>
        ) : null}
      </div>

      {step === 'capture' ? (
        <div className="space-y-5">
          <div>
            <span className="block text-sm font-medium text-[#111827] mb-2">
              Issue photo <span className="text-[#B91C1C]">*</span>
            </span>

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              onChange={handleFileSelected}
              className="sr-only"
              aria-label="Take a photo with camera"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileSelected}
              className="sr-only"
              aria-label="Upload an image from device"
            />

            {!photo ? (
              <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-5 text-center">
                {compressing ? (
                  <div className="py-4 flex flex-col items-center gap-2 text-sm text-[#334155]">
                    <Loader2 className="w-6 h-6 animate-spin text-[#1D4ED8]" aria-hidden="true" />
                    <span>Compressing photo to under 500 KB…</span>
                  </div>
                ) : (
                  <>
                    <p className="text-sm font-medium text-[#1E293B]">
                      Take a clear photo of what needs fixing
                    </p>
                    <p className="text-xs text-[#64748B] mt-1">
                      JPEG, PNG, or WebP · Automatically resized to 1280px max and under 500 KB
                    </p>
                    <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="min-h-[48px] px-4 rounded-xl bg-[#111827] text-white text-sm font-medium hover:bg-[#1F2937] active:scale-[0.99] transition flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                      >
                        <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
                        Take photo
                      </button>
                      <button
                        type="button"
                        onClick={() => galleryInputRef.current?.click()}
                        className="min-h-[48px] px-4 rounded-xl bg-white border border-[#CBD5E1] text-[#111827] text-sm font-medium hover:bg-[#F1F5F9] active:scale-[0.99] transition flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                      >
                        <ImagePlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                        Choose image
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="rounded-xl overflow-hidden border border-[#E5E7EB] bg-[#F8FAFC]">
                <img
                  src={photo.dataUrl}
                  alt="Preview of compressed issue photo"
                  className="w-full max-h-72 object-cover bg-[#E2E8F0]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-white border-t border-[#E5E7EB]">
                  <p className="text-xs font-mono tabular-nums text-[#475569]">
                    {formatBytes(photo.originalBytes)} → {formatBytes(photo.compressedBytes)} ·{' '}
                    {photo.width}×{photo.height}
                  </p>
                  <button
                    type="button"
                    onClick={clearPhoto}
                    disabled={analyzing}
                    className="min-h-[44px] px-3 -my-2 text-xs font-medium text-[#B91C1C] hover:text-[#991B1B] flex items-center gap-1.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B91C1C]"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Remove
                  </button>
                </div>
              </div>
            )}

            {photoError ? (
              <p role="alert" className="mt-2 text-sm text-[#B91C1C] flex items-start gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{photoError}</span>
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="issue-location"
              className="block text-sm font-medium text-[#111827] mb-1.5"
            >
              Campus location <span className="text-[#B91C1C]">*</span>
            </label>
            <select
              id="issue-location"
              value={location}
              onChange={(e) => {
                setLocation(e.target.value);
                if (e.target.value) setLocationError(null);
              }}
              disabled={analyzing}
              className="w-full min-h-[48px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
            >
              <option value="">Select building or area…</option>
              {CAMPUS_LOCATIONS.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
            {locationError ? (
              <p role="alert" className="mt-1.5 text-sm text-[#B91C1C] flex items-start gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{locationError}</span>
              </p>
            ) : null}
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-2 mb-1.5">
              <label htmlFor="issue-note" className="text-sm font-medium text-[#111827]">
                Quick note <span className="text-[#64748B] font-normal">(optional)</span>
              </label>
              <span className="text-xs font-mono tabular-nums text-[#64748B]">
                {note.length}/300
              </span>
            </div>
            <textarea
              id="issue-note"
              rows={2}
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={analyzing}
              placeholder="e.g. Right beside the north stairwell, getting worse since morning"
              className="w-full px-3.5 py-3 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#111827] placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8] resize-none"
            />
          </div>

          <div className="pt-2 space-y-2.5">
            <button
              type="button"
              onClick={handleAnalyzePhoto}
              disabled={analyzing || compressing}
              className="w-full min-h-[48px] px-5 rounded-xl bg-[#1D4ED8] text-white text-sm font-semibold hover:bg-[#1E40AF] disabled:bg-[#93C5FD] disabled:cursor-not-allowed active:scale-[0.99] transition flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span className="font-mono tabular-nums">
                    Analyzing photo… {elapsedSeconds.toFixed(1)}s
                  </span>
                </>
              ) : (
                <>
                  <Wand2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Analyze with AI
                </>
              )}
            </button>

            {analyzing ? (
              <p className="text-xs text-center text-[#64748B]">
                Usually ready in under 8 seconds · Automatically falls back to manual after retry or
                15s timeout
              </p>
            ) : (
              <button
                type="button"
                onClick={handleSkipToManual}
                className="w-full min-h-[44px] text-sm font-medium text-[#475569] hover:text-[#111827] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
              >
                Skip AI and fill in manually
              </button>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmitReport} className="space-y-5" noValidate>
          {aiError ? (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-sm text-[#991B1B] flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-medium">Manual entry mode</p>
                <p className="mt-0.5 text-[#7F1D1D]">{aiError}</p>
              </div>
            </div>
          ) : aiTriaged ? (
            <p className="text-xs text-[#475569] font-mono tabular-nums">
              AI draft ready in {((aiDurationMs ?? 0) / 1000).toFixed(1)}s · Edit any field before
              submitting
            </p>
          ) : (
            <p className="text-xs text-[#475569]">
              Manual report · Complete the details below for {location}
            </p>
          )}

          {photo ? (
            <div className="flex items-center gap-3 pb-4 border-b border-[#E5E7EB]">
              <img
                src={photo.dataUrl}
                alt="Attached issue photo thumbnail"
                className="w-16 h-16 rounded-lg object-cover bg-[#E2E8F0] shrink-0"
              />
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#111827] truncate">{location}</p>
                <p className="text-xs font-mono tabular-nums text-[#64748B] mt-0.5">
                  {formatBytes(photo.compressedBytes)} · {photo.width}×{photo.height}
                </p>
              </div>
            </div>
          ) : null}

          <div>
            <label
              htmlFor="draft-title"
              className="block text-sm font-medium text-[#111827] mb-1.5"
            >
              Issue title <span className="text-[#B91C1C]">*</span>
            </label>
            <input
              id="draft-title"
              type="text"
              maxLength={140}
              value={draft.title}
              onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
              placeholder="e.g. Leaking sink pipe in Level 2 restroom"
              disabled={submitting}
              className="w-full min-h-[48px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#111827] placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="draft-category"
                className="block text-sm font-medium text-[#111827] mb-1.5"
              >
                Category
              </label>
              <select
                id="draft-category"
                value={draft.category}
                onChange={(e) => setDraft((prev) => ({ ...prev, category: e.target.value }))}
                disabled={submitting}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
              >
                {!ISSUE_CATEGORIES.includes(draft.category as (typeof ISSUE_CATEGORIES)[number]) ? (
                  <option value={draft.category}>{draft.category}</option>
                ) : null}
                {ISSUE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="draft-department"
                className="block text-sm font-medium text-[#111827] mb-1.5"
              >
                Department
              </label>
              <select
                id="draft-department"
                value={draft.department}
                onChange={(e) => setDraft((prev) => ({ ...prev, department: e.target.value }))}
                disabled={submitting}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
              >
                {!DEPARTMENTS.includes(draft.department as (typeof DEPARTMENTS)[number]) ? (
                  <option value={draft.department}>{draft.department}</option>
                ) : null}
                {DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <fieldset disabled={submitting}>
            <legend className="text-sm font-medium text-[#111827] mb-2">
              Severity ·{' '}
              <span className="font-normal text-[#475569]">
                {draft.severity}/5 {SEVERITY_LABELS[draft.severity]?.label} —{' '}
                {SEVERITY_LABELS[draft.severity]?.hint}
              </span>
            </legend>
            <div className="grid grid-cols-5 gap-2">
              {[1, 2, 3, 4, 5].map((level) => {
                const active = draft.severity === level;
                return (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDraft((prev) => ({ ...prev, severity: level }))}
                    className={`min-h-[44px] rounded-xl text-sm font-mono tabular-nums font-medium border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                      active
                        ? level >= 4
                          ? 'bg-[#B91C1C] border-[#B91C1C] text-white'
                          : level === 3
                            ? 'bg-[#B45309] border-[#B45309] text-white'
                            : 'bg-[#1D4ED8] border-[#1D4ED8] text-white'
                        : 'bg-white border-[#CBD5E1] text-[#334155] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    {level}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div>
            <label
              htmlFor="draft-complaint"
              className="block text-sm font-medium text-[#111827] mb-1.5"
            >
              Complaint description <span className="text-[#B91C1C]">*</span>
            </label>
            <textarea
              id="draft-complaint"
              rows={4}
              maxLength={2000}
              value={draft.complaint}
              onChange={(e) => setDraft((prev) => ({ ...prev, complaint: e.target.value }))}
              placeholder="Explain what is broken, where it is, and any safety concern."
              disabled={submitting}
              className="w-full px-3.5 py-3 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#111827] placeholder:text-[#94A3B8] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
            />
          </div>

          {formError ? (
            <p role="alert" className="text-sm text-[#B91C1C] flex items-start gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{formError}</span>
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] px-5 rounded-xl bg-[#1D4ED8] text-white text-sm font-semibold hover:bg-[#1E40AF] disabled:bg-[#93C5FD] disabled:cursor-not-allowed active:scale-[0.99] transition flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                Submitting report…
              </>
            ) : (
              <>
                <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                Submit report
              </>
            )}
          </button>
        </form>
      )}
    </section>
  );
}
