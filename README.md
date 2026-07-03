# HabitGrid

A PWA habit tracker with GitHub-contribution-style graphs.

## Spec (agreed 2026-07-03)

- **Stack**: React 18 + Vite 5 + TypeScript, `vite-plugin-pwa`, PocketBase backend.
  (Vite pinned to 5.x and `workbox-build` pinned to 7.1.x via `overrides` for Node 18
  compatibility — workbox 7.4+ is ESM-only/Node 20+. Drop both pins and bump
  `vite-plugin-pwa` when Node is upgraded to 20/22.)
- **Auth**: multi-user email/password signup via PocketBase `users` collection.
- **Habits**: user-created; each has a **name**, **base color** (shades auto-derived),
  **daily goal** (e.g. 3×/day) and **weekly target** (days per week hitting the daily goal, 1–7).
- **Quantity habits / stats (future)**: the entry model is deliberately generic —
  `habit × date × number` with decimals allowed and an optional `unit` on the habit
  ("steps", "hrs"), so quantity tracking (8000 steps, 7.5 hrs sleep) uses the same
  schema. Planned: lifetime stat rollups ("total steps ever walked", "hours slept"),
  which are just sums over `entries` per habit.
- **Graphs**: columns of 7 = one week (Mon–Sun), GitHub-style shading — the closer to the
  daily goal, the darker the cell (5 levels, level 4 = goal met). Faint month labels above.
  Range toggle: 3 months / 6 months / rolling year.
- **Weekly "super block"**: when a week's target is achieved, the week column gets an
  outline in the habit color; consecutive achieved weeks merge into one outlined block,
  and a missed week breaks the block into a gap. Daily cells always keep normal shading.
- **Overall graph**: one grid at the top showing the average completion percentage across
  all habits per day; its weekly outline lights up only when *every* habit hit its weekly
  target that week.
- **Offline (M3)**: full offline logging — queue writes locally, sync to PocketBase on
  reconnect. Until then the app shell is precached (installable) but logging needs network.
- **Hosting**: production at `habits.jake-nguyen.me`, second PocketBase instance on the
  same server as the rental project (PocketHost is a fallback option).

## Milestones

- **M1 (done)**: scaffold, auth, habit CRUD with colors/goals, daily logging,
  contribution grids with weekly super-block outlines, range toggle, PWA manifest.
- **M2**: offline queue + background sync, proper PWA icons (`pwa-192.png` / `pwa-512.png`
  in `public/`), install prompt polish, log/edit past days by tapping a cell,
  direct numeric entry (tap the count to type 8432 instead of pressing + repeatedly).
- **M3**: deploy — PocketBase instance + reverse proxy on `habits.jake-nguyen.me`.
- **M4 (stats)**: per-habit lifetime/rolling stats — totals ("steps ever walked"),
  averages, best streaks; maybe a dedicated stats page.

## Development

1. **PocketBase**: `pb\pocketbase.exe serve` (exe lives in `pb/`, gitignored — re-download
   from https://pocketbase.io/docs/ on a fresh clone). The migration in `pb/pb_migrations/`
   creates the `habits` and `entries` collections automatically on first start.
   Admin UI at http://127.0.0.1:8090/_/ (create a superuser on first visit).
2. **Frontend**: `npm install`, then `npm run dev` — Vite proxies `/api` to
   `127.0.0.1:8090`.

`pb/pb_data/` is gitignored; the migration files are the source of truth for collections.
