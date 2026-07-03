# habitgrid-mcp

MCP server that turns HabitGrid into an AI-analyzable dataset: pull series,
run statistics, render charts, export CSV for R/pandas/Tableau, and push the
best findings back into the app's Life tab as insights.

## Setup

```
cd habitgrid-mcp && npm install
```

Env vars:

- `HABITGRID_TOKEN` (required) — the ingest token from the app's **Stats** page
- `HABITGRID_URL` — default `http://127.0.0.1:8090`
- `HABITGRID_OUT` — chart/CSV output dir, default `./habitgrid-out`

The repo root has a `.mcp.json` so Claude Code picks the server up
automatically — set `HABITGRID_TOKEN` in your environment first. For Claude
Desktop, add the same command/env to `claude_desktop_config.json`.

## Tools

| Tool | What it does |
| --- | --- |
| `list_habits` | Habits/counters with goals, units, colors, baselines |
| `get_entries` | Daily series, filterable by habit and date range |
| `descriptive_stats` | Totals, lifetime, mean/median/max/stddev, streaks, equivalences |
| `correlations` | Pairwise Pearson; `lag=1` tests "A yesterday → B today" |
| `weekday_patterns` | Average per weekday ("most beers on Saturdays") |
| `time_of_day` | Hour-of-day histogram, peak hour, night-owl share |
| `device_history` | Devices used over time (hardware biography) |
| `wrapped` | Spotify-Wrapped stat pack (totals, records, YoY, superlatives) |
| `export_csv` | Writes CSV for R / pandas / Tableau; returns path |
| `chart_line` | SVG line chart (optional rolling average) |
| `chart_bar` | SVG monthly-totals bar chart |
| `chart_heatmap` | GitHub-style calendar heatmap SVG |
| `push_insight` | Publish a finding to the Life tab (tags: correlation/trend/record/wrapped/fun) |
| `push_entries` | Write derived series back via the batch API |

## Example prompts

- "Look at my habit data and find the three most interesting correlations,
  then push them to my Life tab."
- "Generate my 2026 wrapped and narrate it like Spotify would."
- "Export my data to CSV and analyze weekly seasonality in R."
- "Chart my sleep as a 14-day rolling average for this year."

## Smoke test

```
HABITGRID_TOKEN=... npm run smoke
```
