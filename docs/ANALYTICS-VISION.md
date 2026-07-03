# HabitGrid analytics vision

Goal (Jake, 2026-07-03): beyond in-app stats, make HabitGrid data available to
real analysis tools — an AI (via MCP) driving R/Python/Tableau to find
Spotify-Wrapped-grade insights, correlations, and fun tidbits that feed back
into the Life and Stats tabs.

## Phase 1 — data in (DONE)

- `POST /api/habitgrid/ingest` — single-day push (automations).
- `POST /api/habitgrid/ingest-batch` — up to 5000 entries per call, for
  imports and pipeline backfills. Both are token-authenticated and never
  overwrite user-entered data without `overwrite: true`.
- Still to do: friendly import UI (Apple Health XML / Google Takeout / CSV →
  batch endpoint with `source: "import"`).

## Phase 2 — data out (needed before any analysis tooling)

Add read endpoints to `pb_hooks` (same token auth):

- `GET /api/habitgrid/export?format=json|csv` — all habits + entries for the
  token's user. CSV columns: `habit,kind,unit,date,count,daily_goal,source`.
  CSV is the lingua franca: R (`read.csv`), pandas, and Tableau (as a text
  data source or via Hyper API) all consume it directly.
- Optional: `GET /api/habitgrid/summary` — pre-aggregated weekly/monthly
  rollups so casual tools don't re-derive them.

## Phase 3 — MCP server (`habitgrid-mcp/`)

A small TypeScript MCP server (stdio, `@modelcontextprotocol/sdk`) so Claude
can analyze the data conversationally. Config: HabitGrid base URL + ingest
token (env vars). Tools:

- `list_habits()` → names, kinds, units, goals, colors
- `get_entries(habit?, from?, to?)` → daily series
- `get_csv()` → full export (for handing to R/pandas in one shot)
- `push_insight(text, r?, tag?)` → writes to an `insights` collection that
  the Life tab renders alongside locally computed correlations
- `push_entries(entries[])` → wraps ingest-batch (analysis pipelines that
  derive series, e.g. weather, moving averages as their own tracked series)

Analysis flow: Claude (Desktop/Code) + this MCP + a local R or Python
runtime. Claude pulls the CSV, runs real stats (lagged correlations,
seasonality decomposition, changepoint detection), renders ggplot2/matplotlib
charts, and pushes the best findings back via `push_insight` so they appear
in-app. Tableau path: `get_csv` → save file → Tableau text source (no MCP
needed on Tableau's side).

`insights` collection sketch: `user (rel), text, tag (select: correlation |
trend | record | wrapped), r (number, opt), computed (date), pinned (bool)`.
Life tab renders pinned/API insights above the locally computed ones.

## Phase 4 — Wrapped generation

Yearly (or on-demand) job: Claude-via-MCP or a script hits `/export`,
generates the "your year in habits" story (superlatives, equivalences,
correlations, weekday personality), pushes each card as a `wrapped`-tagged
insight; the Life tab gets a story-mode viewer with PNG share export.

## Non-goals for now

- No heavyweight analytics service/database — PocketBase + hooks + external
  tools cover a personal-scale app.
- No third-party analytics SaaS; data stays on Jake's server.
