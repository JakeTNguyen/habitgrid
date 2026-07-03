#!/usr/bin/env node
// HabitGrid MCP server — lets an AI pull habit data, run statistics,
// render charts, export CSV for R/Tableau, and push insights back into
// the app's Life tab.
//
// Env: HABITGRID_URL (default http://127.0.0.1:8090)
//      HABITGRID_TOKEN (the ingest token from the app's Stats page) — required
//      HABITGRID_OUT (chart/CSV output dir, default ./habitgrid-out)
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  OUT_DIR,
  barChart,
  correlations,
  descriptiveStats,
  deviceHistory,
  fetchAll,
  fetchCsv,
  fetchEvents,
  heatmap,
  lineChart,
  pushEntries,
  pushInsight,
  saveSvg,
  seriesByHabit,
  timeOfDay,
  weekdayPatterns,
  wrapped,
} from './lib.js';

const server = new McpServer({ name: 'habitgrid', version: '0.1.0' });

const jsonResult = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }] });

server.tool(
  'list_habits',
  'List all habits and counters with goals, units, colors, baselines, and fun equivalences.',
  {},
  async () => {
    const data = await fetchAll();
    return jsonResult(data.habits);
  },
);

server.tool(
  'get_entries',
  'Daily count series. Optionally filter by habit name and/or from/to dates (YYYY-MM-DD).',
  {
    habit: z.string().optional().describe('habit name (exact)'),
    from: z.string().optional(),
    to: z.string().optional(),
  },
  async ({ habit, from, to }) => {
    const data = await fetchAll();
    const byName = seriesByHabit(data);
    const pick = habit ? [habit] : [...byName.keys()];
    const out = {};
    for (const name of pick) {
      const s = byName.get(name);
      if (!s) return jsonResult({ error: `no habit named '${name}'` });
      out[name] = [...s.map]
        .filter(([d]) => (!from || d >= from) && (!to || d <= to))
        .sort()
        .map(([date, count]) => ({ date, count }));
    }
    return jsonResult(out);
  },
);

server.tool(
  'descriptive_stats',
  'Per-habit statistics: totals, lifetime (incl. baseline), mean/median/max/stddev, streaks, fun equivalences.',
  {},
  async () => jsonResult(descriptiveStats(await fetchAll())),
);

server.tool(
  'correlations',
  'Pairwise Pearson correlations between habit series. lag=0 for same-day, lag=1 to test whether one habit predicts another the NEXT day.',
  {
    lag: z.number().int().min(0).max(7).optional().describe('day offset, default 0'),
    min_abs_r: z.number().min(0).max(1).optional().describe('minimum |r| to report, default 0.25'),
  },
  async ({ lag = 0, min_abs_r = 0.25 }) =>
    jsonResult(correlations(await fetchAll(), { lag, minAbsR: min_abs_r })),
);

server.tool(
  'weekday_patterns',
  'Average count per weekday for each habit — finds "most beers on Saturdays"-style patterns.',
  {},
  async () => jsonResult(weekdayPatterns(await fetchAll())),
);

server.tool(
  'time_of_day',
  'When logging actually happens: per-hour histogram, peak hour, night-owl share (from log-event metadata).',
  {},
  async () => jsonResult(timeOfDay(await fetchEvents())),
);

server.tool(
  'device_history',
  'Devices used to log over time (first/last seen, log counts) — a hardware biography.',
  {},
  async () => jsonResult(deviceHistory(await fetchEvents())),
);

server.tool(
  'wrapped',
  'Spotify-Wrapped-style stat pack: totals, records, year-over-year comparisons, superlatives, night-owl/weekend shares, devices. Narrate it playfully, then push the best lines with push_insight (tag "wrapped").',
  { year: z.number().int().optional().describe('e.g. 2026; omit for all time') },
  async ({ year }) => jsonResult(wrapped(await fetchAll(), await fetchEvents(), year)),
);

server.tool(
  'export_csv',
  'Write the full entry history as a CSV file (columns: habit,kind,unit,daily_goal,weekly_target,date,count,source) for R, pandas, or Tableau. Returns the file path.',
  { filename: z.string().optional() },
  async ({ filename }) => {
    const csv = await fetchCsv();
    mkdirSync(OUT_DIR, { recursive: true });
    const file = path.join(OUT_DIR, filename || `habitgrid-${Date.now()}.csv`);
    writeFileSync(file, csv, 'utf8');
    return jsonResult({ path: file, rows: csv.split('\n').length - 1 });
  },
);

server.tool(
  'chart_line',
  'Render an SVG line chart of a habit (raw daily counts or N-day rolling average). Returns the file path.',
  {
    habit: z.string(),
    rolling_days: z.number().int().min(1).max(90).optional().describe('rolling average window, default 1 (raw)'),
    from: z.string().optional(),
    to: z.string().optional(),
  },
  async ({ habit, rolling_days = 1, from, to }) => {
    const data = await fetchAll();
    const s = seriesByHabit(data).get(habit);
    if (!s) return jsonResult({ error: `no habit named '${habit}'` });
    const days = [...s.map].filter(([d]) => (!from || d >= from) && (!to || d <= to)).sort();
    if (days.length === 0) return jsonResult({ error: 'no data in range' });
    const points = [];
    for (let i = 0; i < days.length; i++) {
      const windowVals = days.slice(Math.max(0, i - rolling_days + 1), i + 1).map(([, c]) => c);
      points.push({ x: days[i][0], y: windowVals.reduce((a, b) => a + b, 0) / windowVals.length });
    }
    const file = saveSvg(
      `line-${habit}`,
      lineChart(points, {
        title: `${habit}${rolling_days > 1 ? ` — ${rolling_days}d rolling avg` : ''}`,
        color: s.habit.color || '#39d353',
      }),
    );
    return jsonResult({ path: file, points: points.length });
  },
);

server.tool(
  'chart_bar',
  'Render an SVG bar chart of monthly totals for a habit (last 12 months). Returns the file path.',
  { habit: z.string() },
  async ({ habit }) => {
    const data = await fetchAll();
    const s = seriesByHabit(data).get(habit);
    if (!s) return jsonResult({ error: `no habit named '${habit}'` });
    const now = new Date();
    const labels = [];
    const values = [];
    for (let i = 11; i >= 0; i--) {
      const m = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const prefix = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
      labels.push(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m.getMonth()]);
      values.push([...s.map].filter(([d]) => d.startsWith(prefix)).reduce((sum, [, c]) => sum + c, 0));
    }
    const file = saveSvg(
      `bar-${habit}`,
      barChart(labels, values, { title: `${habit} — monthly totals`, color: s.habit.color || '#4493f8' }),
    );
    return jsonResult({ path: file });
  },
);

server.tool(
  'chart_heatmap',
  'Render a GitHub-style calendar heatmap SVG for a habit (last 52 weeks). Returns the file path.',
  { habit: z.string() },
  async ({ habit }) => {
    const data = await fetchAll();
    const s = seriesByHabit(data).get(habit);
    if (!s) return jsonResult({ error: `no habit named '${habit}'` });
    const file = saveSvg(
      `heatmap-${habit}`,
      heatmap(s.map, {
        title: `${habit} — last year`,
        color: s.habit.color || '#39d353',
        goal: s.habit.kind === 'counter' ? 0 : s.habit.daily_goal,
      }),
    );
    return jsonResult({ path: file });
  },
);

server.tool(
  'push_insight',
  'Publish an insight to the app\'s Life tab. Use for the best findings only — short, playful, specific (max 300 chars). Tags: correlation, trend, record, wrapped, fun.',
  {
    text: z.string().max(300),
    tag: z.enum(['correlation', 'trend', 'record', 'wrapped', 'fun']).optional(),
    r: z.number().optional().describe('correlation coefficient if applicable'),
  },
  async ({ text, tag = 'fun', r }) => jsonResult(await pushInsight(text, tag, r)),
);

server.tool(
  'push_entries',
  'Write derived daily series back into HabitGrid via the batch API (e.g. a weather correlate habit). Never overwrites user-entered days unless overwrite=true.',
  {
    entries: z.array(z.object({ habit: z.string(), date: z.string(), count: z.number() })).max(5000),
    overwrite: z.boolean().optional(),
  },
  async ({ entries, overwrite = false }) => jsonResult(await pushEntries(entries, overwrite)),
);

const transport = new StdioServerTransport();
await server.connect(transport);
