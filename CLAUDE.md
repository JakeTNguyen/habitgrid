# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

HabitGrid is a PWA habit tracker with GitHub-contribution-style grids. Three
independently-deployable pieces live in one repo:

1. **Frontend** (`src/`) — React 18 + Vite 5 + TypeScript SPA, installable PWA.
2. **Backend** (`pb/`) — PocketBase (a single Go binary + SQLite). Migrations
   define the schema; JS hooks add custom HTTP routes.
3. **MCP server** (`habitgrid-mcp/`) — a separate Node package that reads the
   backend over HTTP and exposes stats/charts/insights to an AI client.

`README.md` is the living design doc (spec + milestones) — read it for product
intent. `docs/ANALYTICS-VISION.md` covers the analytics platform direction.

## Commands

Frontend (repo root):
- `npm run dev` — Vite dev server on :5173, proxies `/api` → `127.0.0.1:8090`.
- `npm run build` — `tsc && vite build`; type errors fail the build. This is the
  only typecheck/lint gate — there is no separate `lint` script and no frontend
  test suite.
- `npm run preview` — serve the production build locally.

Backend (must be running for the frontend to load data):
- `pb\pocketbase.exe serve` — the exe is gitignored; re-download from
  pocketbase.io on a fresh clone. Migrations auto-apply on first start. Admin UI
  at `http://127.0.0.1:8090/_/` (create a superuser on first visit).
- **Restart PocketBase after editing `pb/pb_hooks/*` or `pb/pb_migrations/*`** —
  the hooks file watcher is unreliable on Windows, so changes won't take effect
  until a restart.

MCP server (`habitgrid-mcp/`):
- `npm install` then `npm start` (or it's launched via root `.mcp.json`).
- `HABITGRID_TOKEN=... npm run smoke` — the only automated test; end-to-end
  against a running backend. Needs a token from the app's Stats page.

Production: `docker compose up -d --build` — one container where PocketBase
serves both the API and the built SPA (from `pb_public/`), SQLite in `./pb_data`.

## Architecture notes

**PocketBase migrations are the source of truth for the schema.** `pb/pb_data/`
is gitignored — never hand-edit collections expecting them to persist; add a
migration in `pb/pb_migrations/` (numbered `<unix-ts>_name.js`). The chain so far
builds: `habits` + `entries` (init) → stats fields + `users.ingest_token` →
`kind` → outline/overall colors → `log_events` collection → `insights` →
`users.ai_url/ai_model/ai_key`. Every collection is owner-scoped via
`user = @request.auth.id` rules.

**Data model.** Everything is `habit × date × number`. A unique index on
`entries(habit, date)` enforces one row per habit-day — code relies on this
(create-then-fallback-to-update on collision). Two habit flavours share the table,
distinguished by `kind`: goal **habits** (have `daily_goal`/`weekly_target`,
appear in super-block outlines and the Overall grid) and goalless **counters**
(shade relative to personal best, excluded from Overall). `isCounter()` in
`src/types.ts` is the switch; legacy/empty `kind` means habit.

**Frontend state lives almost entirely in `src/App.tsx`.** It owns habits,
entries (keyed `"habitId|date"`), the offline queue, and derives per-habit count
maps + the Overall average. Pages (`LifePage`, `StatsPage`) and cards are mostly
presentational. There is no router — a `view` string toggles Habits/Counters/
Life/Stats.

**Offline queue** (`src/lib/offline.ts` + the `flush`/`setCount` logic in
`App.tsx`). Writes are optimistic; a failed write is queued in localStorage and
replayed on the `online` event, on a 30s timer, or when the header sync chip is
tapped. The critical rule is `isNetworkError()`: **status 0 or ≥500 = retryable
(queue it); 4xx = permanent (drop it).** A proxy in front of a dead backend
returns 502/504, not a connection error, so 5xx must be treated as "offline."
Conflict policy is last-write-wins per (habit, day). Habit CRUD is online-only.

**Custom HTTP routes live in `pb/pb_hooks/main.pb.js`** (PocketBase's embedded JS
runtime — Goja, not Node; no npm imports, use `$http`, `e.app.*`, `new Record`).
These power everything the SPA's normal collection API can't:
- `POST /api/habitgrid/ingest` + `/ingest-batch` — token-auth (`X-Ingest-Token`,
  matched to `users.ingest_token`) push for automations/imports. Writes
  `source: "api"` and **never overwrites** `manual`/`import`/empty-source rows
  unless `overwrite: true`.
- `GET /api/habitgrid/export` (json|csv) + `/events` — full data pull for the
  MCP server and external analysis tools.
- `POST /api/habitgrid/insight` — token-auth push of a finding to the Life tab.
- `POST /api/habitgrid/analyze` — regular user auth (not token); builds a stat
  pack, calls the user's own OpenAI-compatible endpoint (`users.ai_url/ai_model/
  ai_key`, configured on the Stats tab), and writes insights. Bring-your-own-model.

**The MCP server is a read-mostly analysis layer**, not part of the app runtime.
It talks to the same export/ingest/insight routes over HTTP using
`HABITGRID_TOKEN`; its 14 tools (`src/index.js` + `src/lib.js`) do stats,
correlations, SVG charts, CSV export, and push insights/entries back.

## Version pins (do not bump casually)

`package.json` pins Vite to 5.x and overrides `workbox-build`/`workbox-window`
to 7.1.x for **Node 18** compatibility (workbox 7.4+ is ESM-only/Node 20+). Drop
both pins and bump `vite-plugin-pwa` only when the toolchain moves to Node 20/22.
