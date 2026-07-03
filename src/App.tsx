import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pb } from './lib/pb';
import { isCounter, type Entry, type Habit, type RangeDays } from './types';
import AuthPage from './pages/AuthPage';
import LifePage from './pages/LifePage';
import StatsPage from './pages/StatsPage';
import HabitCard from './components/HabitCard';
import HabitForm, { HabitFormData } from './components/HabitForm';
import OverallColorEditor from './components/OverallColorEditor';
import ContributionGrid, { DayValue } from './components/ContributionGrid';
import { addDays, toKey } from './lib/dates';
import {
  clearCache,
  isNetworkError,
  loadCache,
  loadPending,
  PendingOp,
  saveCache,
  savePending,
} from './lib/offline';
import { flushEvents, recordLogEvent } from './lib/logmeta';

const RANGES: { label: string; days: RangeDays }[] = [
  { label: '3 months', days: 91 },
  { label: '6 months', days: 182 },
  { label: 'Year', days: 364 },
];

const SYNC_RETRY_MS = 30_000;

export default function App() {
  const [authed, setAuthed] = useState(pb.authStore.isValid);
  const cached = useMemo(() => (pb.authStore.isValid ? loadCache() : null), []);
  const [habits, setHabits] = useState<Habit[]>(cached?.habits ?? []);
  const [entries, setEntries] = useState<Record<string, Entry>>(cached?.entries ?? {}); // "habitId|date" -> Entry
  const [pending, setPending] = useState<Record<string, PendingOp>>(loadPending);
  const [offline, setOffline] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [range, setRange] = useState<RangeDays>(182);
  const [view, setView] = useState<'habits' | 'counters' | 'life' | 'stats'>('habits');
  const [adding, setAdding] = useState(false);
  const [overallColor, setOverallColor] = useState('#39d353');
  const [overallOutline, setOverallOutline] = useState('');
  const [editingOverall, setEditingOverall] = useState(false);
  const [loading, setLoading] = useState(!cached);
  const [loadError, setLoadError] = useState('');
  const syncingRef = useRef(false);

  const weeks = range / 7;
  const pendingCount = Object.keys(pending).length;

  // Persist cache + queue so the app works offline next launch
  useEffect(() => {
    if (authed) saveCache({ habits, entries });
  }, [authed, habits, entries]);
  useEffect(() => {
    savePending(pending);
  }, [pending]);

  const load = useCallback(async () => {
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
      setOffline(false);
    } catch (err) {
      if (isNetworkError(err)) {
        setOffline(true); // keep whatever we have cached
      } else {
        setLoadError(err instanceof Error ? err.message : 'Failed to load');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  /** Replay queued writes; abort silently if still unreachable. */
  const flush = useCallback(async () => {
    if (syncingRef.current) return;
    const ops = Object.entries(loadPending());
    if (ops.length === 0) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      for (const [key, op] of ops) {
        try {
          let existing: Entry | null = null;
          try {
            existing = await pb
              .collection('entries')
              .getFirstListItem<Entry>(pb.filter('habit = {:h} && date = {:d}', { h: op.habit, d: op.date }));
          } catch (err) {
            if (isNetworkError(err)) throw err;
            existing = null; // 404 — will create
          }
          const saved = existing
            ? await pb.collection('entries').update<Entry>(existing.id, { count: op.count, source: 'manual' })
            : await pb.collection('entries').create<Entry>({
                user: pb.authStore.model?.id,
                habit: op.habit,
                date: op.date,
                count: op.count,
                source: 'manual',
              });
          setEntries((es) => ({ ...es, [key]: saved }));
          setPending((p) => {
            const copy = { ...p };
            delete copy[key];
            return copy;
          });
        } catch (err) {
          if (isNetworkError(err)) return; // still offline — retry later
          // Real API error (e.g. habit deleted elsewhere): drop the op so it doesn't loop forever
          console.error('Dropping unsyncable op', op, err);
          setPending((p) => {
            const copy = { ...p };
            delete copy[key];
            return copy;
          });
        }
      }
      setOffline(false);
      await load();
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [load]);

  useEffect(() => {
    if (authed) {
      flush();
      load();
      void flushEvents();
      const model = pb.authStore.model as { overall_color?: string; overall_outline_color?: string } | null;
      setOverallColor(model?.overall_color || '#39d353');
      setOverallOutline(model?.overall_outline_color || '');
    }
  }, [authed, load, flush]);

  // Reconnect triggers: browser online event + periodic retry while queued
  useEffect(() => {
    if (!authed) return;
    const onOnline = () => {
      flush();
      void flushEvents();
    };
    window.addEventListener('online', onOnline);
    const timer = window.setInterval(() => {
      if (Object.keys(loadPending()).length > 0) flush();
    }, SYNC_RETRY_MS);
    return () => {
      window.removeEventListener('online', onOnline);
      window.clearInterval(timer);
    };
  }, [authed, flush]);

  // Per-habit date->count maps (pending ops override server state)
  const countsByHabit = useMemo(() => {
    const out: Record<string, Record<string, number>> = {};
    for (const h of habits) out[h.id] = {};
    for (const e of Object.values(entries)) {
      if (out[e.habit]) out[e.habit][e.date] = e.count;
    }
    for (const op of Object.values(pending)) {
      if (out[op.habit]) out[op.habit][op.date] = op.count;
    }
    return out;
  }, [habits, entries, pending]);

  // Overall: average completion across goal habits per day (counters have no goal)
  const goalHabits = useMemo(() => habits.filter((h) => !isCounter(h)), [habits]);
  const overallValues = useMemo(() => {
    const out: Record<string, DayValue> = {};
    if (goalHabits.length === 0) return out;
    const dates = new Set<string>();
    for (const h of goalHabits) {
      for (const date of Object.keys(countsByHabit[h.id] ?? {})) dates.add(date);
    }
    for (const date of dates) {
      let sum = 0;
      let hit = 0;
      for (const h of goalHabits) {
        const ratio = Math.min((countsByHabit[h.id][date] ?? 0) / h.daily_goal, 1);
        sum += ratio;
        if (ratio >= 1) hit++;
      }
      out[date] = {
        ratio: sum / goalHabits.length,
        label: `${hit}/${goalHabits.length} habits done (${Math.round((sum / goalHabits.length) * 100)}%)`,
      };
    }
    return out;
  }, [goalHabits, countsByHabit]);

  // Overall week achieved: every goal habit hit its weekly target that week
  const overallWeekAchieved = useCallback(
    (days: string[]) =>
      goalHabits.length > 0 &&
      goalHabits.every(
        (h) => days.filter((d) => (countsByHabit[h.id][d] ?? 0) >= h.daily_goal).length >= h.weekly_target,
      ),
    [goalHabits, countsByHabit],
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

  /** Set the absolute count for a habit on a date; queues the write when offline. */
  const setCount = useCallback(
    async (habit: Habit, date: string, count: number) => {
      const key = `${habit.id}|${date}`;
      const safe = Math.max(0, count);
      const known = entries[key];
      const prev = pending[key]?.count ?? known?.count ?? 0;
      // Metadata event (time/device/tz/opt-in location) — queued, fire-and-forget
      void recordLogEvent(habit.id, date, safe - prev, safe);
      // Optimistic: pending overrides entries in countsByHabit until the server confirms
      setPending((p) => ({ ...p, [key]: { habit: habit.id, date, count: safe } }));
      try {
        let saved: Entry;
        if (known?.id) {
          saved = await pb.collection('entries').update<Entry>(known.id, { count: safe, source: 'manual' });
        } else {
          try {
            saved = await pb.collection('entries').create<Entry>({
              user: pb.authStore.model?.id,
              habit: habit.id,
              date,
              count: safe,
              source: 'manual',
            });
          } catch (err) {
            if (isNetworkError(err)) throw err;
            // Unique (habit,date) collision — row exists but wasn't in our map
            const existing = await pb
              .collection('entries')
              .getFirstListItem<Entry>(pb.filter('habit = {:h} && date = {:d}', { h: habit.id, d: date }));
            saved = await pb.collection('entries').update<Entry>(existing.id, { count: safe, source: 'manual' });
          }
        }
        setEntries((es) => ({ ...es, [key]: saved }));
        setPending((p) => {
          const copy = { ...p };
          delete copy[key];
          return copy;
        });
        setOffline(false);
      } catch (err) {
        if (isNetworkError(err)) {
          setOffline(true); // op stays queued; flush() will replay it
        } else {
          console.error('Failed to save entry', err);
          setPending((p) => {
            const copy = { ...p };
            delete copy[key];
            return copy;
          });
        }
      }
    },
    [entries, pending],
  );

  const log = useCallback(
    (habit: Habit, date: string, delta: number) => {
      const current = countsByHabit[habit.id]?.[date] ?? 0;
      return setCount(habit, date, current + delta);
    },
    [countsByHabit, setCount],
  );

  function logout() {
    pb.authStore.clear();
    clearCache();
    setHabits([]);
    setEntries({});
    setPending({});
    setAuthed(false);
  }

  if (!authed) return <AuthPage onAuthed={() => setAuthed(true)} />;

  return (
    <div className="app">
      <header className="app-header">
        <h1 className="logo">HabitGrid</h1>
        <div className="header-actions">
          {(offline || syncing || pendingCount > 0) && (
            <button className="sync-chip" onClick={flush} title="Tap to retry sync">
              {syncing ? '↻ syncing…' : offline ? `⚡ offline${pendingCount ? ` · ${pendingCount} queued` : ''}` : `↻ ${pendingCount} to sync`}
            </button>
          )}
          <div className="range-picker">
            <button className={view === 'habits' ? 'active' : ''} onClick={() => setView('habits')}>
              Habits
            </button>
            <button className={view === 'counters' ? 'active' : ''} onClick={() => setView('counters')}>
              Counters
            </button>
            <button className={view === 'life' ? 'active' : ''} onClick={() => setView('life')}>
              Life
            </button>
            <button className={view === 'stats' ? 'active' : ''} onClick={() => setView('stats')}>
              Stats
            </button>
          </div>
          {(view === 'habits' || view === 'counters') && (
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
          )}
          <button className="link" onClick={logout}>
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
      ) : view === 'life' ? (
        <LifePage habits={habits} fallbackEntries={entries} />
      ) : view === 'stats' ? (
        <StatsPage habits={habits} fallbackEntries={entries} />
      ) : (
        <>
          {view === 'habits' && goalHabits.length > 0 && (
            <section className="card overall">
              <header className="card-header">
                <h3>Overall</h3>
                <div className="card-actions">
                  <span className="goal-badge">avg of all habits</span>
                  <button className="icon" title="Colors" onClick={() => setEditingOverall(!editingOverall)}>
                    ✎
                  </button>
                </div>
              </header>
              {editingOverall && (
                <OverallColorEditor
                  color={overallColor}
                  outline={overallOutline}
                  onCancel={() => setEditingOverall(false)}
                  onSaved={(c, o) => {
                    setOverallColor(c);
                    setOverallOutline(o);
                    setEditingOverall(false);
                  }}
                />
              )}
              <ContributionGrid
                values={overallValues}
                color={overallColor}
                outlineColor={overallOutline || undefined}
                weeks={weeks}
                weekAchieved={overallWeekAchieved}
              />
            </section>
          )}

          {(view === 'counters' ? habits.filter(isCounter) : goalHabits).map((h) => (
            <HabitCard
              key={h.id}
              habit={h}
              counts={countsByHabit[h.id] ?? {}}
              weeks={weeks}
              onLog={log}
              onSet={setCount}
              onUpdate={updateHabit}
              onDelete={deleteHabit}
            />
          ))}

          {view === 'counters' && habits.filter(isCounter).length === 0 && !adding && (
            <p className="muted">
              Counters track anything with a number and no goal — beers drank, coffees, pages, sneezes.
            </p>
          )}

          {adding ? (
            <section className="card">
              <HabitForm
                defaultKind={view === 'counters' ? 'counter' : 'habit'}
                onSave={addHabit}
                onCancel={() => setAdding(false)}
              />
            </section>
          ) : (
            <button className="add-habit" onClick={() => setAdding(true)}>
              {view === 'counters' ? '+ Add counter' : '+ Add habit'}
            </button>
          )}
        </>
      )}
    </div>
  );
}
