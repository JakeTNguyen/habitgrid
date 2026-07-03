import type { Habit } from '../types';
import { addDays, toKey, todayKey } from './dates';
import type { EntryLite } from './stats';

export interface Insight {
  text: string;
  r: number; // correlation strength, used for ordering
  days: number;
}

const MIN_OVERLAP_DAYS = 14;
const MIN_ACTIVE_DAYS = 5; // each series needs some nonzero days in the overlap
const MIN_R = 0.4;

function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    cov += dx * dy;
    vx += dx * dx;
    vy += dy * dy;
  }
  if (vx === 0 || vy === 0) return null; // constant series — no signal
  return cov / Math.sqrt(vx * vy);
}

/**
 * Pairwise same-day correlations between all tracked series over the span
 * both have been tracked. Unlogged days count as 0. Only clear signals
 * (|r| >= 0.4 across >= 14 shared days) are surfaced.
 */
export function computeInsights(habits: Habit[], byHabit: Record<string, EntryLite[]>): Insight[] {
  const today = todayKey();
  const series = habits
    .map((h) => {
      const entries = byHabit[h.id] ?? [];
      const map = new Map<string, number>();
      for (const e of entries) if (e.count > 0) map.set(e.date, e.count);
      const dates = [...map.keys()].sort();
      return { habit: h, map, first: dates[0] ?? null };
    })
    .filter((s) => s.first !== null);

  const insights: Insight[] = [];
  for (let a = 0; a < series.length; a++) {
    for (let b = a + 1; b < series.length; b++) {
      const A = series[a];
      const B = series[b];
      const start = A.first! > B.first! ? A.first! : B.first!;
      const xs: number[] = [];
      const ys: number[] = [];
      for (let d = new Date(start); ; d = addDays(d, 1)) {
        const key = toKey(d);
        if (key > today) break;
        xs.push(A.map.get(key) ?? 0);
        ys.push(B.map.get(key) ?? 0);
      }
      if (xs.length < MIN_OVERLAP_DAYS) continue;
      if (xs.filter((v) => v > 0).length < MIN_ACTIVE_DAYS) continue;
      if (ys.filter((v) => v > 0).length < MIN_ACTIVE_DAYS) continue;
      const r = pearson(xs, ys);
      if (r === null || Math.abs(r) < MIN_R) continue;
      const strength = Math.abs(r) >= 0.7 ? 'strongly' : 'tend to';
      const text =
        r > 0
          ? `More ${A.habit.name} and more ${B.habit.name} ${strength} go together`
          : `More ${A.habit.name} ${strength === 'strongly' ? 'strongly means' : 'tends to mean'} less ${B.habit.name}`;
      insights.push({ text, r, days: xs.length });
    }
  }
  return insights.sort((x, y) => Math.abs(y.r) - Math.abs(x.r)).slice(0, 5);
}
