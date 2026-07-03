import { useEffect, useMemo, useRef, useState } from 'react';
import { pb } from '../lib/pb';
import type { Entry, Habit } from '../types';
import { computeStats, EntryLite, fmt } from '../lib/stats';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function useCountUp(target: number, ms = 900): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    let raf: number;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setValue(target * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat-tile">
      <span className="stat-tile-value">{value}</span>
      <span className="stat-tile-label">{label}</span>
      {sub && <span className="stat-tile-sub">{sub}</span>}
    </div>
  );
}

function StatCard({ habit, entries }: { habit: Habit; entries: EntryLite[] }) {
  const stats = useMemo(() => computeStats(habit, entries), [habit, entries]);
  const lifetime = useCountUp(stats.lifetime);
  const unit = habit.unit || 'times';
  const eq = habit.fun_factor > 0 && habit.fun_label ? stats.lifetime / habit.fun_factor : null;

  const rated = stats.weekdayRates
    .map((rate, i) => ({ rate, i }))
    .filter((x): x is { rate: number; i: number } => x.rate !== null);
  const best = rated.length >= 2 ? rated.reduce((a, b) => (b.rate > a.rate ? b : a)) : null;
  const worst = rated.length >= 2 ? rated.reduce((a, b) => (b.rate < a.rate ? b : a)) : null;
  const peak = stats.seasonal.length >= 2 ? stats.seasonal.reduce((a, b) => (b.avg > a.avg ? b : a)) : null;

  return (
    <section className="card stat-card" style={{ '--habit-color': habit.color } as React.CSSProperties}>
      <header className="card-header">
        <h3 style={{ color: habit.color }}>{habit.name}</h3>
        <span className="goal-badge">
          {stats.firstDate ? `tracking since ${stats.firstDate}` : 'no logs yet'}
        </span>
      </header>

      <div className="stat-hero">
        <span className="stat-number" style={{ color: habit.color }}>
          {fmt(Number.isInteger(stats.lifetime) ? Math.round(lifetime) : lifetime)}
        </span>
        <span className="stat-unit">{unit} · lifetime</span>
      </div>
      {eq !== null && (
        <p className="stat-eq">≈ {fmt(eq)} {habit.fun_label}</p>
      )}
      {(habit.baseline || 0) > 0 && (
        <p className="stat-note">includes {fmt(habit.baseline)} from before HabitGrid</p>
      )}

      <div className="stat-tiles">
        <Tile label="best day" value={stats.bestDay ? fmt(stats.bestDay.count) : '—'} sub={stats.bestDay?.date} />
        <Tile label="longest streak" value={`${stats.longestStreak}d`} />
        <Tile label="current streak" value={`${stats.currentStreak}d`} />
        <Tile label="perfect weeks" value={String(stats.perfectWeeks)} />
        <Tile label="days logged" value={String(stats.daysLogged)} />
      </div>

      {best && worst && best.i !== worst.i && (
        <div className="stat-weekdays">
          <div className="wd-bars">
            {stats.weekdayRates.map((rate, i) => (
              <div key={i} className="wd" title={rate !== null ? `${WEEKDAYS[i]}: ${Math.round(rate * 100)}%` : WEEKDAYS[i]}>
                <div className="wd-bar">
                  <div className="wd-fill" style={{ height: `${Math.round((rate ?? 0) * 100)}%` }} />
                </div>
                <span className="wd-label">{WEEKDAYS[i][0]}</span>
              </div>
            ))}
          </div>
          <p className="stat-note">
            strongest on {WEEKDAYS[best.i]}s ({Math.round(best.rate * 100)}%) · weakest on {WEEKDAYS[worst.i]}s ({Math.round(worst.rate * 100)}%)
          </p>
        </div>
      )}

      {peak && (
        <p className="stat-note">
          {stats.seasonal.map((s) => `${s.season} avg ${fmt(s.avg)}`).join(' · ')} — you peak in {peak.season}
        </p>
      )}
    </section>
  );
}

function IngestSettings() {
  const model = pb.authStore.model;
  const [token, setToken] = useState<string>((model as { ingest_token?: string } | null)?.ingest_token ?? '');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  async function regenerate() {
    if (token && !confirm('Generate a new token? Existing automations will stop working until updated.')) return;
    setBusy(true);
    try {
      const bytes = new Uint8Array(24);
      crypto.getRandomValues(bytes);
      const fresh = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      const updated = await pb.collection('users').update(model!.id, { ingest_token: fresh });
      pb.authStore.save(pb.authStore.token, updated);
      setToken(fresh);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card ingest-card">
      <header className="card-header">
        <h3>Automatic tracking</h3>
        <span className="goal-badge">iOS Shortcuts · Tasker · scripts</span>
      </header>
      <p className="muted small">
        Automations can push counts (steps, hours slept…) without opening the app. Point them at:
      </p>
      <pre className="ingest-example">{`POST /api/habitgrid/ingest
X-Ingest-Token: ${token || '<generate a token below>'}

{"habit": "Steps", "count": 8432, "date": "YYYY-MM-DD"}`}</pre>
      <p className="muted small">
        The habit is matched by name. Automatic pushes never overwrite a day you logged manually.
      </p>
      <div className="form-actions">
        <button onClick={regenerate} disabled={busy}>
          {token ? 'Regenerate token' : 'Generate token'}
        </button>
        {token && (
          <button
            className="secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(token);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? 'Copied ✓' : 'Copy token'}
          </button>
        )}
      </div>
    </section>
  );
}

interface Props {
  habits: Habit[];
  /** last-year entries already in memory, used when the full fetch fails offline */
  fallbackEntries: Record<string, Entry>;
}

export default function StatsPage({ habits, fallbackEntries }: Props) {
  const [byHabit, setByHabit] = useState<Record<string, EntryLite[]> | null>(null);
  const [partial, setPartial] = useState(false);
  const fetchedRef = useRef(false);

  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;
    (async () => {
      const group = (list: { habit: string; date: string; count: number }[]) => {
        const out: Record<string, EntryLite[]> = {};
        for (const e of list) (out[e.habit] ??= []).push({ date: e.date, count: e.count });
        return out;
      };
      try {
        const all = await pb
          .collection('entries')
          .getFullList<Entry>({ fields: 'habit,date,count', sort: 'date' });
        setByHabit(group(all));
      } catch {
        setByHabit(group(Object.values(fallbackEntries)));
        setPartial(true);
      }
    })();
  }, [fallbackEntries]);

  if (byHabit === null) return <p className="muted">Crunching your numbers…</p>;

  return (
    <>
      {partial && (
        <p className="muted small">⚡ offline — stats computed from the last year of cached data only.</p>
      )}
      {habits.map((h) => (
        <StatCard key={h.id} habit={h} entries={byHabit[h.id] ?? []} />
      ))}
      {habits.length === 0 && <p className="muted">Add a habit first — then the numbers get fun.</p>}
      <IngestSettings />
    </>
  );
}
