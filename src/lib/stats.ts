import { isCounter, type Habit } from '../types';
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
  weekdayAvgs: (number | null)[]; // Mon..Sun average count (counters: "most beers on Saturdays")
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
    weekdayAvgs: Array(7).fill(null),
    seasonal: [],
  };
  if (dates.length === 0) return empty;

  let bestDay: EntryLite | null = null;
  for (const [date, count] of byDate) {
    if (!bestDay || count > bestDay.count) bestDay = { date, count };
  }

  // Counters have no goal: a "met" day is simply a logged day
  const goal = isCounter(habit) ? Number.MIN_VALUE : habit.daily_goal;
  const met = (d: string) => (byDate.get(d) ?? 0) >= goal && byDate.has(d);

  // Walk every day from first log to today for streaks + weekday rates/avgs
  const first = new Date(dates[0]);
  let longestStreak = 0;
  let run = 0;
  const weekdayHit = Array(7).fill(0);
  const weekdaySum = Array(7).fill(0);
  const weekdayTotal = Array(7).fill(0);
  for (let d = new Date(first); ; d = addDays(d, 1)) {
    const key = toKey(d);
    if (key > today) break;
    const dow = (d.getDay() + 6) % 7; // Mon=0
    weekdayTotal[dow]++;
    weekdaySum[dow] += byDate.get(key) ?? 0;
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
  const weekdayAvgs = weekdayTotal.map((total, i) => (total >= 2 ? weekdaySum[i] / total : null));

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
    weekdayAvgs,
    seasonal,
  };
}

export function fmt(n: number): string {
  if (!isFinite(n)) return '—';
  if (Number.isInteger(n) || Math.abs(n) >= 100) return Math.round(n).toLocaleString();
  return n.toFixed(Math.abs(n) < 10 ? 2 : 1);
}

// ---------- data-nerd stats ----------

export interface MonthStat {
  month: string; // "2026-06"
  total: number;
  daysLogged: number;
  hitDays: number;
  daysElapsed: number; // calendar days of that month that have passed
}

export interface NerdStats {
  sums: { d7: number; d30: number; d90: number; d365: number; all: number };
  avgPerLoggedDay: number;
  median: number;
  max: number;
  stddev: number;
  hitRateAll: number; // goal-hit days / days since first log
  longestGap: number; // longest run of unlogged days between logs
  monthly: MonthStat[]; // last 6 months, newest first
  spark: number[]; // 30-day trailing average, one point per day, last 365 days
}

export function computeNerdStats(habit: Habit, entries: EntryLite[]): NerdStats {
  const byDate = new Map<string, number>();
  for (const e of entries) {
    if (e.count > 0) byDate.set(e.date, e.count);
  }
  const dates = [...byDate.keys()].sort();
  const today = todayKey();
  const now = new Date();
  // Counters: "hit" simply means logged that day
  const goal = isCounter(habit) ? Number.MIN_VALUE : habit.daily_goal;

  const cutoff = (days: number) => toKey(addDays(now, -(days - 1)));
  const sums = { d7: 0, d30: 0, d90: 0, d365: 0, all: 0 };
  for (const [date, count] of byDate) {
    sums.all += count;
    if (date >= cutoff(365)) sums.d365 += count;
    if (date >= cutoff(90)) sums.d90 += count;
    if (date >= cutoff(30)) sums.d30 += count;
    if (date >= cutoff(7)) sums.d7 += count;
  }

  const values = [...byDate.values()].sort((a, b) => a - b);
  const n = values.length;
  const mean = n ? sums.all / n : 0;
  const median = n ? (n % 2 ? values[(n - 1) / 2] : (values[n / 2 - 1] + values[n / 2]) / 2) : 0;
  const max = n ? values[n - 1] : 0;
  const stddev = n ? Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / n) : 0;

  // Goal-hit rate + longest gap over the whole tracked span
  let hitDays = 0;
  let spanDays = 0;
  let longestGap = 0;
  let gap = 0;
  if (dates.length > 0) {
    for (let d = new Date(dates[0]); ; d = addDays(d, 1)) {
      const key = toKey(d);
      if (key > today) break;
      spanDays++;
      if (byDate.has(key)) {
        if ((byDate.get(key) ?? 0) >= goal) hitDays++;
        gap = 0;
      } else {
        gap++;
        if (gap > longestGap) longestGap = gap;
      }
    }
  }

  // Last 6 calendar months, newest first
  const monthly: MonthStat[] = [];
  for (let i = 0; i < 6; i++) {
    const m = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
    const monthEnd = new Date(m.getFullYear(), m.getMonth() + 1, 0);
    const daysElapsed = i === 0 ? now.getDate() : monthEnd.getDate();
    let total = 0;
    let daysLogged = 0;
    let hit = 0;
    for (const [date, count] of byDate) {
      if (date.startsWith(key)) {
        total += count;
        daysLogged++;
        if (count >= goal) hit++;
      }
    }
    monthly.push({ month: key, total, daysLogged, hitDays: hit, daysElapsed });
  }

  // 30-day trailing average over the last 365 days (unlogged days count as 0)
  const DAYS = 365;
  const WINDOW = 30;
  const spark: number[] = [];
  let windowSum = 0;
  for (let i = DAYS + WINDOW - 1; i >= 0; i--) {
    windowSum += byDate.get(toKey(addDays(now, -i))) ?? 0;
    const processed = DAYS + WINDOW - 1 - i; // 0-based index of this day
    if (processed >= WINDOW) windowSum -= byDate.get(toKey(addDays(now, -(i + WINDOW)))) ?? 0;
    if (processed >= WINDOW - 1) spark.push(windowSum / WINDOW);
  }

  return {
    sums,
    avgPerLoggedDay: mean,
    median,
    max,
    stddev,
    hitRateAll: spanDays ? hitDays / spanDays : 0,
    longestGap,
    monthly,
    spark,
  };
}
