# SnapFix — Campus Issue Reporter

Mobile-first campus maintenance reporter with browser photo compression, server-side Gemini AI triage, PostgreSQL persistence, database-enforced voting, staff fix verification, and Row Level Security templates for Supabase + Vercel deployment.

## Build Phases

1. **Phase 1 (Done):** Report flow + browser photo compression (`<= 1280px`, `< 500 KB`) + server-side Gemini AI triage (strict JSON validated, 15s timeout, 1 retry, manual fallback) + PostgreSQL storage (`issues`, `votes`, `status_history`) + live recent reports list.
2. **Phase 2 (Done):** Filterable Board (`All` / `Open` / `In Progress` / `Fixed`), sort by newest or severity, 12-card pagination with lazy-loaded images, Issue Detail timeline, and DB-enforced one-vote-per-device `"Me too"`.
3. **Phase 3 (Done):** Server-verified staff passcode sign-in (with one-time `scrypt` hashed setup fallback when `STAFF_PASSCODE` is unset), status transitions, after-photo upload, and advisory AI Fix Check (`{ fixed, confidence, reason }`) requiring explicit staff confirmation or rejection.

## Security & Protecting API Keys

- **No private keys in frontend code:** `GEMINI_API_KEY`, `STAFF_PASSCODE`, `SESSION_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, and PostgreSQL `SQL_*` credentials are read strictly on the server from `process.env`. None use the `VITE_` prefix, and none are bundled into browser JavaScript.
- **Ignore secret files:** `.gitignore` blocks `.env`, `.env.*` (except `.env.example`), `*.pem`, `*.key`, and service-account JSON files. Double-check staged files before pushing to GitHub.
- **Environment placeholders only:** `.env.example` contains variable names and harmless placeholders—never real secrets. Configure real values in **AI Studio → Settings → Secrets** or **Vercel → Project Settings → Environment Variables**.
- **Public client config note:** `firebase-applet-config.json` contains only Firebase's public web app identifiers (no Admin SDK private key or Gemini key). If deploying outside AI Studio, restrict the Firebase browser key to your production domain(s) in Google Cloud Console.
- **Row Level Security & server-only staff writes:** In `supabase/schema.sql`, direct client updates/deletes on `issues` and writes to `status_history` are blocked; staff mutations run only through `/api/staff/*` after verifying the server-issued `Bearer` token.
- **In-memory staff sessions:** Staff auth tokens stay in React memory only (never stored in `localStorage` or `sessionStorage`).
- **Database-enforced voting & safe rendering:** `votes` has a `UNIQUE (issue_id, device_id)` constraint so duplicate votes return `409 Conflict`. All SQL queries are parameterized, photo uploads are MIME/size validated, and user text renders via React JSX without raw HTML injection.

## Tech Stack

- **Frontend:** React 19, Vite, Tailwind CSS v4, TypeScript
- **Live AI Studio Backend:** Express (`server.ts`) + Cloud SQL for PostgreSQL + Drizzle ORM
- **Standalone Vercel + Supabase Files:**
  - `supabase/schema.sql` — Postgres schema, unique vote constraint, triggers, RLS policies, `snapfix-photos` bucket policies, and 10 fictional sample issues
  - `api/triage.ts` — Gemini AI triage serverless function
  - `api/issues.ts`, `api/issues/[id].ts`, `api/issues/[id]/vote.ts` — board, detail timeline, and voting functions
  - `api/staff/status.ts`, `api/staff/login.ts`, `api/staff/issues/[id]/status.ts`, `api/staff/issues/[id]/fix-check.ts`, `api/staff/issues/[id]/decision.ts` — protected staff functions
  - `vercel.json` — SPA and `/api/*` routing
- **AI:** `@google/genai` Interactions API using `process.env.GEMINI_MODEL` (defaults to `gemini-helium`).

## Environment Variables

Copy `.env.example` to `.env` for local runs (never commit `.env`):

```env
GEMINI_API_KEY="MY_GEMINI_API_KEY"
GEMINI_MODEL="gemini-helium"
APP_URL="MY_APP_URL"
STAFF_PASSCODE=""

# Optional standalone Vercel + Supabase variables
SUPABASE_URL=""
SUPABASE_SERVICE_ROLE_KEY=""
SUPABASE_STORAGE_BUCKET="snapfix-photos"
VITE_SUPABASE_URL=""
VITE_SUPABASE_ANON_KEY=""
```

In AI Studio, `GEMINI_API_KEY` and Cloud SQL `SQL_*` parameters are injected automatically at runtime.

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Deploying to Vercel + Supabase

1. Run `supabase/schema.sql` in the **Supabase SQL Editor** (creates tables, triggers, RLS policies, `snapfix-photos` bucket, and 10 fictional sample issues).
2. Import this GitHub repository into **Vercel**.
3. Set `GEMINI_API_KEY`, `GEMINI_MODEL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `STAFF_PASSCODE`, and optionally `SESSION_SECRET` in Vercel Environment Variables.
4. Deploy. `vercel.json` routes `/api/*` to serverless functions (30s max duration) and all other routes to `index.html`.

## QA Verification Checklist

| Case | Steps | Expected Result | Phase |
| --- | --- | --- | --- |
| **Empty form** | Tap **Analyze with AI** without choosing a photo or location. | Inline accessible errors appear; no API call fires. | 1 |
| **Huge file** | Pick a >20 MB image or a 6–12 MB phone photo. | >20 MB shows a clear error before decoding; 6–12 MB compresses to `<=1280px` and `<500 KB`. | 1 |
| **Non-image** | Select a `.pdf`, `.txt`, or `.svg` file. | Rejected immediately with `"Only JPEG, PNG, or WebP images are supported."` | 1 |
| **AI failure / timeout** | Disconnect network, use an invalid `GEMINI_MODEL`, or wait >15 s. | Retries once on invalid JSON/timeout, then switches to **Manual entry mode** keeping photo and location. | 1 |
| **Double submit** | Double-tap **Analyze with AI** or **Submit report**. | Button disables immediately with progress/timer; only one request is sent. | 1 |
| **360px screen** | Open DevTools at `360×640`. | Single-column layout, zero horizontal scroll, `44px+` tap targets. | 1 |
| **Double vote** | Tap **"Me too"** twice from one device (or repeat `POST /api/issues/:id/vote`). | DB unique index returns `409 Conflict`; count increments only once. | 2 |
| **Wrong passcode** | Open **Staff** tab and submit an incorrect passcode (after setting `STAFF_PASSCODE` or claiming setup). | Server returns `401`; status updates and fix decisions stay blocked. | 3 |

## AI Response Time Logging

- **Server logs:** `[SnapFix AI triage] ... duration=<ms>ms` and `[SnapFix AI fix-check] ... duration=<ms>ms`
- **Browser console:** `[SnapFix client] AI triage succeeded in <ms>ms...` and `[SnapFix client] AI fix check completed in <ms>ms...`
- **Database:** Stored per issue in `issues.ai_duration_ms` and `issues.ai_fix_check`.
