# SnapFix — Campus Issue Reporter

Mobile-first campus maintenance reporter with browser photo compression, server-side Gemini AI triage, PostgreSQL persistence, and Row Level Security templates for Supabase + Vercel deployment.

## Build Phases

1. **Phase 1 (Done):** Report flow + browser photo compression (`<= 1280px`, `< 500 KB`) + server-side Gemini AI triage (JSON validated, 15s timeout, 1 retry, manual fallback) + PostgreSQL storage (`issues`, `votes`, `status_history`) + live recent reports list.
2. **Phase 2 (Done):** Full Board with Open / In Progress / Fixed filters, sort by newest or severity, 12-card pagination with lazy images, Issue Detail timeline, and DB-enforced one-vote-per-device `"Me too"`.
3. **Phase 3 (Current):** Staff passcode auth (server-verified via `STAFF_PASSCODE` or one-time hashed setup), status transitions, after-photo uploads, and AI Fix Check (`{ fixed, confidence, reason }`) requiring explicit staff confirmation or rejection.

## Tech Stack

- **Frontend:** React 19, Vite, Tailwind CSS v4, TypeScript
- **Live AI Studio Backend:** Express (`server.ts`) + Cloud SQL for PostgreSQL + Drizzle ORM
- **Standalone Deployment Files:**
  - `/supabase/schema.sql` — Supabase Postgres schema, unique vote constraint, triggers, RLS policies, `snapfix-photos` storage bucket policies, and 10 fictional sample issues
  - `/api/triage.ts` & `/api/issues.ts` — Vercel serverless handlers
  - `/vercel.json` — SPA and `/api/*` routing
- **AI:** `@google/genai` Interactions API using `process.env.GEMINI_MODEL` (defaults to `gemini-helium`). All AI calls run server-side only and log elapsed duration (`ms`).

## Environment Variables

Copy `.env.example` to `.env` for local or Vercel deployment (never commit `.env`):

```env
GEMINI_API_KEY="your-gemini-api-key"
GEMINI_MODEL="gemini-helium"
APP_URL="http://localhost:3000"
STAFF_PASSCODE=""

# Standalone Supabase + Vercel only
SUPABASE_URL=""
SUPABASE_SERVICE_ROLE_KEY=""
SUPABASE_STORAGE_BUCKET="snapfix-photos"
VITE_SUPABASE_URL=""
VITE_SUPABASE_ANON_KEY=""
```

In AI Studio, the preview runtime injects `GEMINI_API_KEY` and Cloud SQL `SQL_*` parameters automatically.

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Deploying to Vercel + Supabase

1. Run `/supabase/schema.sql` in the **Supabase SQL Editor** (creates tables, RLS policies, storage bucket `snapfix-photos`, and 10 sample issues).
2. Import the repository into **Vercel**.
3. Configure `GEMINI_API_KEY`, `GEMINI_MODEL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `STAFF_PASSCODE` in Vercel Environment Variables.
4. Deploy. `vercel.json` routes `/api/*` to serverless functions and all other routes to `index.html`.

## Verification Checklist (Manual / QA)

> Note: Automated runtime/browser tests have **not** been claimed as passed unless explicitly executed. Run each check below manually against the deployed preview.

| Case | Steps | Expected Result | Phase |
| --- | --- | --- | --- |
| **Empty form** | Tap **Analyze with AI** without choosing a photo or location. | Inline accessible errors appear for both photo and location; no API request fires. | 1 |
| **Huge file** | Pick a >20 MB image file (or a 6–12 MB phone photo). | Files >20 MB show a clear size error before decoding; 6–12 MB images compress to `<=1280px` and `<500 KB` with before/after size shown. | 1 |
| **Non-image** | Select a `.pdf`, `.txt`, or `.svg` file. | Rejected immediately with `"Only JPEG, PNG, or WebP images are supported."` | 1 |
| **AI failure / timeout** | Disconnect network, use an invalid `GEMINI_MODEL`, or wait >15 s. | Server logs attempt timings, retries once on invalid JSON/timeout, then returns fallback flag; UI displays a clear warning banner and opens the **Manual entry mode** form without losing the photo or location. | 1 |
| **Double submit** | Tap **Analyze with AI** or **Submit report** twice rapidly. | Button immediately disables and shows progress text/elapsed timer; only one request is sent. | 1 |
| **360px screen** | Resize browser or DevTools device toolbar to `360×640`. | Single-column layout, zero horizontal scroll, all buttons `>=44px` tall, slim sticky header + bottom tabs (`<=15%` viewport height on 640px). | 1 |
| **Double vote** | Tap **"Me too"** twice on the same issue from one device. | Database `UNIQUE (issue_id, device_id)` blocks the second insert; vote count increments only once. | 2 |
| **Wrong passcode** | Open Staff view and enter an incorrect passcode. | Server returns `401`; status changes and fix confirmations are denied. | 3 |

## AI Response Time Logging

- **Server logs:** `[SnapFix AI triage] attempt=<n>/2 model=<id> duration=<ms>ms status=<ok|ai_timeout|ai_invalid|ai_unavailable>`
- **Browser console:** `[SnapFix client] AI triage succeeded in <ms>ms (round-trip <ms>ms, attempts=<n>).`
- **Database:** Stored per submitted issue in `issues.ai_duration_ms`.
