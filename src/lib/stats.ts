import type { Habit } from '../types';
import { addDays, startOfWeek, toKey, todayKey } from './dates';

export interface EntryLite {
  date: string;
  count: number;
}

export interface HabitStats {
  lifetime: number; // baseline + everything logged
  logged: number;
  daysLogged: number;
  firstDate: string | null;
  bestDay: EntryLite | null;
  longestStreak: number; // consecutive days hitting the daily goal
  currentStreak: number;
  perfectWeeks: number; // completed weeks meeting the weekly target
  weekdayRates: (number | null)[]; // Mon..Sun goal-hit rate, null = no data yet
  seasonal: { season: string; avg: number; days: number }[];
}

const SEASONS = ['Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer', 'Summer', 'Summer', 'Autumn', 'Autumn', 'Autumn', 'Winter'];

export function computeStats(habit: Habit, entries: EntryLite[]): HabitStats {
  const byDate = new Map<string, number>();
  for (const e of entries) {
    if (e.count > 0) byDate.set(e.date, e.count);
  }
  const dates = [...byDate.keys()].sort();
  const today = todayKey();
  const baseline = habit.baseline || 0;
  const logged = entries.reduce((s, e) => s + e.count, 0);

  const empty: HabitStats = {
    lifetime: baseline + logged,
    logged,
    daysLogged: byDate.size,
    firstDate: dates[0] ?? null,
    bestDay: null,
    longestStreak: 0,
    currentStreak: 0,
    perfectWeeks: 0,
    weekdayRates: Array(7).fill(null),
    seasonal: [],
  };
  if (dates.length === 0) return empty;

  let bestDay: EntryLite | null = null;
  for (const [date, count] of byDate) {
    if (!bestDay || count > bestDay.count) bestDay = { date, count };
  }

  const met = (d: string) => (byDate.get(d) ?? 0) >= habit.daily_goal;

  // Walk every day from first log to today for streaks + weekday rates
  const first = new Date(dates[0]);
  let longestStreak = 0;
  let run = 0;
  const weekdayHit = Array(7).fill(0);
  const weekdayTotal = Array(7).fill(0);
  for (let d = new Date(first); ; d = addDays(d, 1)) {
    const key = toKey(d);
    if (key > today) break;
    const dow = (d.getDay() + 6) % 7; // Mon=0
    weekdayTotal[dow]++;
    if (met(key)) {
      weekdayHit[dow]++;
      run++;
      if (run > longestStreak) longestStreak = run;
    } else {
      run = 0;
    }
  }

  // Current streak: count back from today, forgiving an unlogged today
  let currentStreak = 0;
  let cursor = new Date();
  if (!met(today)) cursor = addDays(cursor, -1);
  for (; met(toKey(cursor)); cursor = addDays(cursor, -1)) currentStreak++;

  // Perfect weeks: completed Mon–Sun weeks meeting the weekly target
  let perfectWeeks = 0;
  const thisMonday = startOfWeek(new Date());
  for (let monday = startOfWeek(first); toKey(monday) < toKey(thisMonday); monday = addDays(monday, 7)) {
    let hits = 0;
    for (let i = 0; i < 7; i++) {
      if (met(toKey(addDays(monday, i)))) hits++;
    }
    if (hits >= habit.weekly_target) perfectWeeks++;
  }

  const weekdayRates = weekdayTotal.map((total, i) => (total >= 2 ? weekdayHit[i] / total : null));

  // Seasonal averages of the raw counts (e.g. "you sleep longer in winter")
  const seasonSum = new Map<string, { sum: number; days: number }>();
  for (const [date, count] of byDate) {
    const season = SEASONS[Number(date.slice(5, 7)) - 1];
    const s = seasonSum.get(season) ?? { sum: 0, days: 0 };
    s.sum += count;
    s.days++;
    seasonSum.set(season, s);
  }
  const seasonal = ['Winter', 'Spring', 'Summer', 'Autumn']
    .map((season) => {
      const s = seasonSum.get(season);
      return s && s.days >= 7 ? { season, avg: s.sum / s.days, days: s.days } : null;
    })
    .filter((s): s is { season: string; avg: number; days: number } => s !== null);

  return {
    ...empty,
    bestDay,
    longestStreak,
    currentStreak,
    perfectWeeks,
    weekdayRates,
    seasonal,
  };
}

export function fmt(n: number): string {
  if (!isFinite(n)) return '—';
  if (Number.isInteger(n) || Math.abs(n) >= 100) return Math.round(n).toLocaleString();
  return n.toFixed(Math.abs(n) < 10 ? 2 : 1);
}
