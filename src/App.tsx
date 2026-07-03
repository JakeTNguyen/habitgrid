import { useCallback, useEffect, useMemo, useState } from 'react';
import { pb } from './lib/pb';
import type { Entry, Habit, RangeDays } from './types';
import AuthPage from './pages/AuthPage';
import HabitCard from './components/HabitCard';
import HabitForm, { HabitFormData } from './components/HabitForm';
import ContributionGrid, { DayValue } from './components/ContributionGrid';
import { addDays, toKey } from './lib/dates';

const RANGES: { label: string; days: RangeDays }[] = [
  { label: '3 months', days: 91 },
  { label: '6 months', days: 182 },
  { label: 'Year', days: 364 },
];

export default function App() {
  const [authed, setAuthed] = useState(pb.authStore.isValid);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [entries, setEntries] = useState<Record<string, Entry>>({}); // "habitId|date" -> Entry
  const [range, setRange] = useState<RangeDays>(182);
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const weeks = range / 7;

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const since = toKey(addDays(new Date(), -366));
      const [habitList, entryList] = await Promise.all([
        pb.collection('habits').getFullList<Habit>({ sort: 'created', filter: 'archived = false' }),
        pb.collection('entries').getFullList<Entry>({ filter: pb.filter('date >= {:since}', { since }) }),
      ]);
      setHabits(habitList);
      const map: Record<string, Entry> = {};
      for (const e of entryList) map[`${e.habit}|${e.date}`] = e;
      setEntries(map);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authed) load();
  }, [authed, load]);

  // Per-habit date->count maps
  const countsByHabit = useMemo(() => {
    const out: Record<string, Record<string, number>> = {};
    for (const h of habits) out[h.id] = {};
    for (const e of Object.values(entries)) {
      if (out[e.habit]) out[e.habit][e.date] = e.count;
    }
    return out;
  }, [habits, entries]);

  // Overall: average completion ratio across all habits per day
  const overallValues = useMemo(() => {
    const out: Record<string, DayValue> = {};
    if (habits.length === 0) return out;
    const dates = new Set<string>();
    for (const e of Object.values(entries)) dates.add(e.date);
    for (const date of dates) {
      let sum = 0;
      let hit = 0;
      for (const h of habits) {
        const ratio = Math.min((countsByHabit[h.id][date] ?? 0) / h.daily_goal, 1);
        sum += ratio;
        if (ratio >= 1) hit++;
      }
      out[date] = {
        ratio: sum / habits.length,
        label: `${hit}/${habits.length} habits done (${Math.round((sum / habits.length) * 100)}%)`,
      };
    }
    return out;
  }, [habits, entries, countsByHabit]);

  // Overall week achieved: every habit hit its weekly target that week
  const overallWeekAchieved = useCallback(
    (days: string[]) =>
      habits.length > 0 &&
      habits.every(
        (h) => days.filter((d) => (countsByHabit[h.id][d] ?? 0) >= h.daily_goal).length >= h.weekly_target,
      ),
    [habits, countsByHabit],
  );

  async function addHabit(data: HabitFormData) {
    const created = await pb.collection('habits').create<Habit>({
      ...data,
      user: pb.authStore.model?.id,
      archived: false,
    });
    setHabits((hs) => [...hs, created]);
    setAdding(false);
  }

  async function updateHabit(habit: Habit, data: Partial<Habit>) {
    const updated = await pb.collection('habits').update<Habit>(habit.id, data);
    setHabits((hs) => hs.map((h) => (h.id === habit.id ? updated : h)));
  }

  async function deleteHabit(habit: Habit) {
    await pb.collection('habits').delete(habit.id);
    setHabits((hs) => hs.filter((h) => h.id !== habit.id));
  }

  async function log(habit: Habit, date: string, delta: number) {
    const key = `${habit.id}|${date}`;
    const existing = entries[key];
    const newCount = Math.max(0, (existing?.count ?? 0) + delta);
    // Optimistic update
    setEntries((es) => ({
      ...es,
      [key]: existing
        ? { ...existing, count: newCount }
        : { id: '', user: pb.authStore.model?.id ?? '', habit: habit.id, date, count: newCount },
    }));
    try {
      if (existing?.id) {
        const updated = await pb.collection('entries').update<Entry>(existing.id, { count: newCount });
        setEntries((es) => ({ ...es, [key]: updated }));
      } else {
        const created = await pb.collection('entries').create<Entry>({
          user: pb.authStore.model?.id,
          habit: habit.id,
          date,
          count: newCount,
        });
        setEntries((es) => ({ ...es, [key]: created }));
      }
    } catch {
      // Roll back on failure (offline queue comes in M3)
      setEntries((es) => {
        const copy = { ...es };
        if (existing) copy[key] = existing;
        else delete copy[key];
        return copy;
      });
    }
  }

  if (!authed) return <AuthPage onAuthed={() => setAuthed(true)} />;

  return (
    <div className="app">
      <header className="app-header">
        <h1 className="logo">HabitGrid</h1>
        <div className="header-actions">
          <div className="range-picker">
            {RANGES.map((r) => (
              <button
                key={r.days}
                className={range === r.days ? 'active' : ''}
                onClick={() => setRange(r.days)}
              >
                {r.label}
              </button>
            ))}
          </div>
          <button
            className="link"
            onClick={() => {
              pb.authStore.clear();
              setAuthed(false);
            }}
          >
            Log out
          </button>
        </div>
      </header>

      {loading ? (
        <p className="muted">Loading…</p>
      ) : loadError ? (
        <p className="error">
          {loadError} — is PocketBase running? <button className="link" onClick={load}>Retry</button>
        </p>
      ) : (
        <>
          {habits.length > 0 && (
            <section className="card overall">
              <header className="card-header">
                <h3>Overall</h3>
                <span className="goal-badge">avg of all habits</span>
              </header>
              <ContributionGrid
                values={overallValues}
                color="#39d353"
                weeks={weeks}
                weekAchieved={overallWeekAchieved}
              />
            </section>
          )}

          {habits.map((h) => (
            <HabitCard
              key={h.id}
              habit={h}
              counts={countsByHabit[h.id] ?? {}}
              weeks={weeks}
              onLog={log}
              onUpdate={updateHabit}
              onDelete={deleteHabit}
            />
          ))}

          {adding ? (
            <section className="card">
              <HabitForm onSave={addHabit} onCancel={() => setAdding(false)} />
            </section>
          ) : (
            <button className="add-habit" onClick={() => setAdding(true)}>+ Add habit</button>
          )}
        </>
      )}
    </div>
  );
}
