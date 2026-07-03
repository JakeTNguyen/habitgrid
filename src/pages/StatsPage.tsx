import { useMemo } from 'react';
import { isCounter, type Entry, type Habit } from '../types';
import { computeNerdStats, EntryLite, fmt } from '../lib/stats';
import { useAllEntries } from '../lib/useAllEntries';
import IngestSettings from '../components/IngestSettings';
import AiSettingsCard from '../components/AiSettingsCard';
import LogMetaCard from '../components/LogMetaCard';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function Sparkline({ data, color }: { data: number[]; color: string }) {
  const max = Math.max(...data, 0.0001);
  const points = data
    .map((v, i) => `${((i / (data.length - 1)) * 364).toFixed(1)},${(38 - (v / max) * 34).toFixed(1)}`)
    .join(' ');
  return (
    <svg className="spark" viewBox="0 0 365 40" preserveAspectRatio="none" aria-label="30-day trend">
      <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function NerdCard({ habit, entries }: { habit: Habit; entries: EntryLite[] }) {
  const s = useMemo(() => computeNerdStats(habit, entries), [habit, entries]);
  const counter = isCounter(habit);
  const unit = habit.unit || '×';
  const hasTrend = s.spark.some((v) => v > 0);

  return (
    <section className="card" style={{ '--habit-color': habit.color } as React.CSSProperties}>
      <header className="card-header">
        <h3 style={{ color: habit.color }}>{habit.name}</h3>
        <span className="goal-badge">
          {counter ? `counter${habit.unit ? ` · ${habit.unit}` : ''}` : `goal ${habit.daily_goal} ${unit}/day`}
        </span>
      </header>

      <div className="stat-tiles">
        <div className="stat-tile"><span className="stat-tile-value">{fmt(s.sums.d7)}</span><span className="stat-tile-label">7 days</span></div>
        <div className="stat-tile"><span className="stat-tile-value">{fmt(s.sums.d30)}</span><span className="stat-tile-label">30 days</span></div>
        <div className="stat-tile"><span className="stat-tile-value">{fmt(s.sums.d90)}</span><span className="stat-tile-label">90 days</span></div>
        <div className="stat-tile"><span className="stat-tile-value">{fmt(s.sums.d365)}</span><span className="stat-tile-label">365 days</span></div>
        <div className="stat-tile"><span className="stat-tile-value">{fmt(s.sums.all)}</span><span className="stat-tile-label">all logged</span></div>
      </div>

      <div className="stat-tiles">
        <div className="stat-tile"><span className="stat-tile-value">{fmt(s.avgPerLoggedDay)}</span><span className="stat-tile-label">mean / logged day</span></div>
        <div className="stat-tile"><span className="stat-tile-value">{fmt(s.median)}</span><span className="stat-tile-label">median</span></div>
        <div className="stat-tile"><span className="stat-tile-value">{fmt(s.max)}</span><span className="stat-tile-label">max</span></div>
        <div className="stat-tile"><span className="stat-tile-value">{fmt(s.stddev)}</span><span className="stat-tile-label">std dev</span></div>
        <div className="stat-tile"><span className="stat-tile-value">{Math.round(s.hitRateAll * 100)}%</span><span className="stat-tile-label">{counter ? 'days logged rate' : 'goal-hit rate'}</span></div>
        <div className="stat-tile"><span className="stat-tile-value">{s.longestGap}d</span><span className="stat-tile-label">longest gap</span></div>
      </div>

      {hasTrend && (
        <div className="spark-block">
          <Sparkline data={s.spark} color={habit.color} />
          <p className="stat-note">30-day rolling average · last 365 days</p>
        </div>
      )}

      <table className="month-table">
        <thead>
          <tr><th>month</th><th>total</th><th>avg/logged</th><th>{counter ? 'days logged' : 'days hit'}</th><th>{counter ? 'logged rate' : 'hit rate'}</th></tr>
        </thead>
        <tbody>
          {s.monthly.map((m) => {
            const label = `${MONTHS[Number(m.month.slice(5, 7)) - 1]} ${m.month.slice(2, 4)}`;
            return (
              <tr key={m.month} className={m.daysLogged === 0 ? 'month-empty' : ''}>
                <td>{label}</td>
                <td>{fmt(m.total)}</td>
                <td>{m.daysLogged ? fmt(m.total / m.daysLogged) : '—'}</td>
                <td>{m.hitDays}/{m.daysElapsed}</td>
                <td>{m.daysElapsed ? Math.round((m.hitDays / m.daysElapsed) * 100) : 0}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

interface Props {
  habits: Habit[];
  fallbackEntries: Record<string, Entry>;
}

export default function StatsPage({ habits, fallbackEntries }: Props) {
  const { byHabit, partial } = useAllEntries(fallbackEntries);

  if (byHabit === null) return <p className="muted">Crunching your numbers…</p>;

  return (
    <>
      {partial && (
        <p className="muted small">⚡ offline — stats computed from the last year of cached data only.</p>
      )}
      {habits.map((h) => (
        <NerdCard key={h.id} habit={h} entries={byHabit[h.id] ?? []} />
      ))}
      {habits.length === 0 && <p className="muted">Add a habit first.</p>}
      <AiSettingsCard />
      <IngestSettings />
      <LogMetaCard />
    </>
  );
}
