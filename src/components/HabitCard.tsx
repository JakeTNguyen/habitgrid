import { useState } from 'react';
import type { Habit } from '../types';
import ContributionGrid, { DayValue } from './ContributionGrid';
import HabitForm from './HabitForm';
import { todayKey } from '../lib/dates';

interface Props {
  habit: Habit;
  /** date -> count for this habit */
  counts: Record<string, number>;
  weeks: number;
  onLog: (habit: Habit, date: string, delta: number) => void;
  onUpdate: (habit: Habit, data: Partial<Habit>) => Promise<void>;
  onDelete: (habit: Habit) => void;
}

export default function HabitCard({ habit, counts, weeks, onLog, onUpdate, onDelete }: Props) {
  const [editing, setEditing] = useState(false);
  const today = todayKey();
  const todayCount = counts[today] ?? 0;
  const done = todayCount >= habit.daily_goal;
  const unit = habit.unit || '';

  const values: Record<string, DayValue> = {};
  for (const [date, count] of Object.entries(counts)) {
    values[date] = {
      ratio: count / habit.daily_goal,
      label: `${count} / ${habit.daily_goal}${unit ? ` ${unit}` : ''}`,
    };
  }

  const weekAchieved = (days: string[]) =>
    days.filter((d) => (counts[d] ?? 0) >= habit.daily_goal).length >= habit.weekly_target;

  return (
    <section className="card">
      <header className="card-header">
        <h3 style={{ color: habit.color }}>{habit.name}</h3>
        <div className="card-actions">
          <span className="goal-badge">
            {habit.daily_goal} {unit || '×'}/day · {habit.weekly_target} d/wk
          </span>
          <button className="icon" onClick={() => setEditing(!editing)} title="Edit">✎</button>
          <button
            className="icon danger"
            title="Delete"
            onClick={() => {
              if (confirm(`Delete "${habit.name}" and all its history?`)) onDelete(habit);
            }}
          >
            ✕
          </button>
        </div>
      </header>

      {editing ? (
        <HabitForm
          initial={habit}
          onCancel={() => setEditing(false)}
          onSave={async (data) => {
            await onUpdate(habit, data);
            setEditing(false);
          }}
        />
      ) : (
        <>
          <div className="today-row">
            <button
              className="log-btn"
              onClick={() => onLog(habit, today, -1)}
              disabled={todayCount === 0}
            >
              −
            </button>
            <span className={`today-count${done ? ' done' : ''}`} style={done ? { color: habit.color } : undefined}>
              {todayCount} / {habit.daily_goal}{unit ? ` ${unit}` : ''} today {done && '✓'}
            </span>
            <button className="log-btn" onClick={() => onLog(habit, today, 1)}>+</button>
          </div>
          <ContributionGrid values={values} color={habit.color} weeks={weeks} weekAchieved={weekAchieved} />
        </>
      )}
    </section>
  );
}
