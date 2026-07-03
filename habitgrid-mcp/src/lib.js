// Data client, statistics, and SVG chart rendering for the HabitGrid MCP server.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const BASE = process.env.HABITGRID_URL || 'http://127.0.0.1:8090';
const TOKEN = process.env.HABITGRID_TOKEN || '';
const OUT_DIR = process.env.HABITGRID_OUT || path.join(process.cwd(), 'habitgrid-out');

// ---------- data access ----------

async function api(pathname) {
  const res = await fetch(BASE + pathname, { headers: { 'X-Ingest-Token': TOKEN } });
  if (!res.ok) throw new Error(`HabitGrid API ${res.status}: ${await res.text()}`);
  return res;
}

/** { habits: [...], entries: [...] } — entries reference habits by id */
export async function fetchAll() {
  return (await api('/api/habitgrid/export')).json();
}

export async function fetchCsv() {
  return (await api('/api/habitgrid/export?format=csv')).text();
}

/** log_events with time/device/location metadata */
export async function fetchEvents() {
  return (await (await api('/api/habitgrid/events')).json()).events;
}

export async function pushInsight(text, tag = 'fun', r) {
  const res = await fetch(BASE + '/api/habitgrid/insight', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Ingest-Token': TOKEN },
    body: JSON.stringify({ text, tag, r }),
  });
  if (!res.ok) throw new Error(`push failed ${res.status}: ${await res.text()}`);
  return res.json();
}

export async function pushEntries(entries, overwrite = false) {
  const res = await fetch(BASE + '/api/habitgrid/ingest-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Ingest-Token': TOKEN },
    body: JSON.stringify({ entries, overwrite }),
  });
  if (!res.ok) throw new Error(`batch failed ${res.status}: ${await res.text()}`);
  return res.json();
}

// ---------- series helpers ----------

export function seriesByHabit(data) {
  const out = new Map(); // habit name -> { habit, map: date->count }
  const byId = new Map(data.habits.map((h) => [h.id, h]));
  for (const h of data.habits) out.set(h.name, { habit: h, map: new Map() });
  for (const e of data.entries) {
    const h = byId.get(e.habit);
    if (h && e.count > 0) out.get(h.name).map.set(e.date, e.count);
  }
  return out;
}

const DAY = 86_400_000;
const key = (d) => new Date(d).toISOString().slice(0, 10);

function* eachDay(from, to) {
  for (let t = new Date(from + 'T12:00Z').getTime(); key(t) <= to; t += DAY) yield key(t);
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- statistics ----------

export function descriptiveStats(data) {
  const out = [];
  for (const [name, { habit, map }] of seriesByHabit(data)) {
    const values = [...map.values()].sort((a, b) => a - b);
    const n = values.length;
    const sum = values.reduce((a, b) => a + b, 0);
    const mean = n ? sum / n : 0;
    const dates = [...map.keys()].sort();
    let streak = 0;
    let best = 0;
    if (dates.length) {
      const isCounter = habit.kind === 'counter';
      const goal = isCounter ? Number.MIN_VALUE : habit.daily_goal;
      let run = 0;
      for (const d of eachDay(dates[0], today())) {
        if ((map.get(d) ?? 0) >= goal && map.has(d)) run++;
        else run = 0;
        if (run > best) best = run;
      }
      streak = best;
    }
    out.push({
      habit: name,
      kind: habit.kind || 'habit',
      unit: habit.unit,
      days_logged: n,
      first: dates[0] ?? null,
      total: sum,
      lifetime: sum + (habit.baseline || 0),
      mean_per_logged_day: round(mean),
      median: n ? values[Math.floor((n - 1) / 2)] : 0,
      max: n ? values[n - 1] : 0,
      stddev: round(Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / (n || 1))),
      longest_streak_days: streak,
      fun_equivalent:
        habit.fun_factor > 0 && habit.fun_label
          ? `${round((sum + (habit.baseline || 0)) / habit.fun_factor)} ${habit.fun_label}`
          : null,
    });
  }
  return out;
}

function pearson(xs, ys) {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    cov += (xs[i] - mx) * (ys[i] - my);
    vx += (xs[i] - mx) ** 2;
    vy += (ys[i] - my) ** 2;
  }
  return vx && vy ? cov / Math.sqrt(vx * vy) : null;
}

/**
 * Pairwise correlations. lag=0: same-day. lag=1: does habit A yesterday
 * predict habit B today (both directions reported).
 */
export function correlations(data, { lag = 0, minOverlap = 14, minAbsR = 0.25 } = {}) {
  const series = [...seriesByHabit(data).values()].filter((s) => s.map.size >= 5);
  const results = [];
  for (let a = 0; a < series.length; a++) {
    for (let b = 0; b < series.length; b++) {
      if (lag === 0 && b <= a) continue; // symmetric — dedupe
      if (lag !== 0 && a === b) continue;
      const A = series[a];
      const B = series[b];
      const dA = [...A.map.keys()].sort();
      const dB = [...B.map.keys()].sort();
      const start = dA[0] > dB[0] ? dA[0] : dB[0];
      const xs = [];
      const ys = [];
      for (const d of eachDay(start, today())) {
        const shifted = lag ? key(new Date(d + 'T12:00Z').getTime() - lag * DAY) : d;
        xs.push(A.map.get(shifted) ?? 0);
        ys.push(B.map.get(d) ?? 0);
      }
      if (xs.length < minOverlap) continue;
      const r = pearson(xs, ys);
      if (r === null || Math.abs(r) < minAbsR) continue;
      results.push({
        a: A.habit.name + (lag ? ` (${lag}d earlier)` : ''),
        b: B.habit.name,
        r: round(r),
        days: xs.length,
        reading: r > 0 ? 'move together' : 'move oppositely',
      });
    }
  }
  return results.sort((x, y) => Math.abs(y.r) - Math.abs(x.r));
}

export function weekdayPatterns(data) {
  const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const out = [];
  for (const [name, { map }] of seriesByHabit(data)) {
    if (map.size < 7) continue;
    const sums = Array(7).fill(0);
    const counts = Array(7).fill(0);
    for (const [d, c] of map) {
      const dow = (new Date(d + 'T12:00Z').getUTCDay() + 6) % 7;
      sums[dow] += c;
      counts[dow]++;
    }
    const avgs = sums.map((s, i) => (counts[i] ? round(s / counts[i]) : 0));
    const max = avgs.indexOf(Math.max(...avgs));
    const min = avgs.indexOf(Math.min(...avgs.filter((v) => v > 0).length ? avgs : [0]));
    out.push({ habit: name, weekday_avgs: Object.fromEntries(WD.map((w, i) => [w, avgs[i]])), peak: WD[max], low: WD[min] });
  }
  return out;
}

export function timeOfDay(events) {
  const hours = Array(24).fill(0);
  for (const ev of events) {
    if (ev.delta <= 0) continue;
    const h = Number(ev.ts.slice(11, 13));
    if (Number.isNaN(h)) continue;
    hours[h]++;
  }
  const total = hours.reduce((a, b) => a + b, 0);
  const peak = hours.indexOf(Math.max(...hours));
  const night = hours.slice(21).reduce((a, b) => a + b, 0) + hours.slice(0, 4).reduce((a, b) => a + b, 0);
  return {
    total_logs: total,
    logs_per_hour: hours,
    peak_hour: total ? `${peak}:00` : null,
    night_owl_share: total ? round(night / total) : 0,
    note: 'hours are client-local at log time',
  };
}

export function deviceHistory(events) {
  const map = new Map();
  for (const ev of events) {
    const d = ev.device || 'Unknown';
    const day = ev.ts.slice(0, 10);
    const row = map.get(d) ?? { device: d, logs: 0, first: day, last: day };
    row.logs++;
    if (day < row.first) row.first = day;
    if (day > row.last) row.last = day;
    map.set(d, row);
  }
  return [...map.values()].sort((a, b) => (a.first < b.first ? -1 : 1));
}

/** Wrapped-style stat pack for a year (or all time). The AI narrates this. */
export function wrapped(data, events, year) {
  const inYear = (d) => !year || d.startsWith(String(year));
  const stats = [];
  let topHabit = null;
  for (const [name, { habit, map }] of seriesByHabit(data)) {
    const days = [...map].filter(([d]) => inYear(d));
    if (days.length === 0) continue;
    const total = days.reduce((s, [, c]) => s + c, 0);
    const bestDay = days.reduce((m, x) => (x[1] > m[1] ? x : m));
    const goalDays =
      habit.kind === 'counter' ? days.length : days.filter(([, c]) => c >= habit.daily_goal).length;
    // previous-year comparison
    const prevDays = year ? [...map].filter(([d]) => d.startsWith(String(year - 1))) : [];
    const prevTotal = prevDays.reduce((s, [, c]) => s + c, 0);
    const s = {
      habit: name,
      kind: habit.kind || 'habit',
      unit: habit.unit,
      total: round(total),
      days_active: days.length,
      goal_hit_days: goalDays,
      best_day: { date: bestDay[0], count: bestDay[1] },
      vs_previous_year: prevTotal ? `${round(((total - prevTotal) / prevTotal) * 100)}%` : null,
      fun_equivalent:
        habit.fun_factor > 0 && habit.fun_label ? `${round(total / habit.fun_factor)} ${habit.fun_label}` : null,
    };
    stats.push(s);
    if (!topHabit || goalDays > topHabit.goal_hit_days) topHabit = s;
  }

  const yearEvents = events.filter((ev) => inYear(ev.date) && ev.delta > 0);
  const tod = timeOfDay(yearEvents);
  const devices = deviceHistory(yearEvents);
  const weekend = yearEvents.filter((ev) => [0, 6].includes(new Date(ev.date + 'T12:00Z').getUTCDay())).length;

  return {
    period: year ? String(year) : 'all time',
    habits: stats,
    most_consistent: topHabit?.habit ?? null,
    total_logs: yearEvents.length,
    peak_logging_hour: tod.peak_hour,
    night_owl_share: tod.night_owl_share,
    weekend_share: yearEvents.length ? round(weekend / yearEvents.length) : 0,
    devices_used: devices.map((d) => d.device),
    hint: 'Narrate playfully (Spotify Wrapped style); push the best lines via push_insight tag=wrapped.',
  };
}

const round = (n) => Math.round(n * 100) / 100;

// ---------- SVG charts ----------

const THEME = { bg: '#0d1117', card: '#161b22', border: '#30363d', text: '#e6edf3', muted: '#8b949e' };

function svgDoc(width, height, inner, title) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="Segoe UI, sans-serif">
<rect width="${width}" height="${height}" fill="${THEME.bg}" rx="12"/>
${title ? `<text x="20" y="30" fill="${THEME.text}" font-size="16" font-weight="600">${esc(title)}</text>` : ''}
${inner}
</svg>`;
}

const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);

export function saveSvg(name, svg) {
  mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, `${name.replace(/[^\w-]/g, '_')}-${Date.now()}.svg`);
  writeFileSync(file, svg, 'utf8');
  return file;
}

export function lineChart(points, { title = '', color = '#39d353' } = {}) {
  const W = 760;
  const H = 300;
  const pad = { l: 50, r: 20, t: 46, b: 34 };
  const ys = points.map((p) => p.y);
  const maxY = Math.max(...ys, 1);
  const px = (i) => pad.l + (i / Math.max(points.length - 1, 1)) * (W - pad.l - pad.r);
  const py = (v) => H - pad.b - (v / maxY) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)},${py(p.y).toFixed(1)}`).join(' ');
  const ticks = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const v = maxY * f;
      return `<text x="${pad.l - 8}" y="${py(v) + 4}" fill="${THEME.muted}" font-size="10" text-anchor="end">${round(v)}</text>
<line x1="${pad.l}" x2="${W - pad.r}" y1="${py(v)}" y2="${py(v)}" stroke="${THEME.border}" stroke-width="0.5"/>`;
    })
    .join('');
  const xlabels = [0, Math.floor(points.length / 2), points.length - 1]
    .filter((i, idx, arr) => points[i] && arr.indexOf(i) === idx)
    .map((i) => `<text x="${px(i)}" y="${H - 12}" fill="${THEME.muted}" font-size="10" text-anchor="middle">${esc(points[i].x)}</text>`)
    .join('');
  return svgDoc(W, H, `${ticks}${xlabels}<path d="${d}" fill="none" stroke="${color}" stroke-width="2"/>`, title);
}

export function barChart(labels, values, { title = '', color = '#4493f8' } = {}) {
  const W = 760;
  const H = 300;
  const pad = { l: 50, r: 20, t: 46, b: 40 };
  const maxV = Math.max(...values, 1);
  const bw = (W - pad.l - pad.r) / values.length;
  const bars = values
    .map((v, i) => {
      const h = (v / maxV) * (H - pad.t - pad.b);
      return `<rect x="${(pad.l + i * bw + bw * 0.12).toFixed(1)}" y="${(H - pad.b - h).toFixed(1)}" width="${(bw * 0.76).toFixed(1)}" height="${h.toFixed(1)}" fill="${color}" rx="3"/>
<text x="${(pad.l + i * bw + bw / 2).toFixed(1)}" y="${H - 14}" fill="${THEME.muted}" font-size="10" text-anchor="middle">${esc(labels[i])}</text>
<text x="${(pad.l + i * bw + bw / 2).toFixed(1)}" y="${(H - pad.b - h - 6).toFixed(1)}" fill="${THEME.text}" font-size="10" text-anchor="middle">${round(values[i])}</text>`;
    })
    .join('');
  return svgDoc(W, H, bars, title);
}

/** GitHub-style calendar heatmap for one habit (weeks as columns, Mon-Sun). */
export function heatmap(map, { title = '', color = '#39d353', goal = 0, days = 364 } = {}) {
  const cell = 12;
  const gap = 3;
  const weeks = Math.ceil(days / 7);
  const W = weeks * (cell + gap) + 60;
  const H = 7 * (cell + gap) + 70;
  const now = new Date();
  const dow = (now.getDay() + 6) % 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow - (weeks - 1) * 7);
  const max = Math.max(...map.values(), 1);
  let cells = '';
  let months = '';
  let lastMonth = -1;
  for (let w = 0; w < weeks; w++) {
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + w * 7 + i);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (d > now) continue;
      const v = map.get(k) ?? 0;
      const ratio = goal > 0 ? Math.min(v / goal, 1) : v / max;
      const opacity = v === 0 ? 0.08 : 0.25 + ratio * 0.75;
      cells += `<rect x="${40 + w * (cell + gap)}" y="${46 + i * (cell + gap)}" width="${cell}" height="${cell}" rx="3" fill="${color}" opacity="${opacity.toFixed(2)}"><title>${k}: ${v}</title></rect>`;
      if (i === 0 && d.getMonth() !== lastMonth) {
        lastMonth = d.getMonth();
        months += `<text x="${40 + w * (cell + gap)}" y="40" fill="${THEME.muted}" font-size="10">${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][lastMonth]}</text>`;
      }
    }
  }
  return svgDoc(W, H, months + cells, title);
}

export { OUT_DIR };
