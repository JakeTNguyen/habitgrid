import { useState } from 'react';
import { isCounter, type Habit } from '../types';
import ContributionGrid, { DayValue } from './ContributionGrid';
import HabitForm from './HabitForm';
import { todayKey } from '../lib/dates';

interface Props {
  habit: Habit;
  /** date -> count for this habit */
  counts: Record<string, number>;
  weeks: number;
  onLog: (habit: Habit, date: string, delta: number) => void;
  onSet: (habit: Habit, date: string, count: number) => void;
  onUpdate: (habit: Habit, data: Partial<Habit>) => Promise<void>;
  onDelete: (habit: Habit) => void;
}

export default function HabitCard({ habit, counts, weeks, onLog, onSet, onUpdate, onDelete }: Props) {
  const [editing, setEditing] = useState(false);
  const [editingDay, setEditingDay] = useState<string | null>(null);
  const [dayValue, setDayValue] = useState('');
  const [typingToday, setTypingToday] = useState(false);
  const [todayValue, setTodayValue] = useState('');
  const today = todayKey();
  const todayCount = counts[today] ?? 0;
  const counter = isCounter(habit);
  const done = !counter && todayCount >= habit.daily_goal;
  const unit = habit.unit || '';

  // Counters have no goal — shade relative to the personal best instead
  const maxCount = counter ? Math.max(...Object.values(counts), 1) : 0;
  const values: Record<string, DayValue> = {};
  for (const [date, count] of Object.entries(counts)) {
    values[date] = counter
      ? { ratio: count / maxCount, label: `${count}${unit ? ` ${unit}` : ''}` }
      : {
          ratio: count / habit.daily_goal,
          label: `${count} / ${habit.daily_goal}${unit ? ` ${unit}` : ''}`,
        };
  }

  const weekAchieved = counter
    ? undefined
    : (days: string[]) =>
        days.filter((d) => (counts[d] ?? 0) >= habit.daily_goal).length >= habit.weekly_target;

  function openDayEditor(date: string) {
    setEditingDay(date);
    setDayValue(String(counts[date] ?? 0));
  }

  function saveDay() {
    if (editingDay !== null) {
      const n = Number(dayValue);
      if (!Number.isNaN(n)) onSet(habit, editingDay, n);
    }
    setEditingDay(null);
  }

  function saveToday() {
    const n = Number(todayValue);
    if (!Number.isNaN(n)) onSet(habit, today, n);
    setTypingToday(false);
  }

  return (
    <section className="card">
      <header className="card-header">
        <h3 style={{ color: habit.color }}>{habit.name}</h3>
        <div className="card-actions">
          <span className="goal-badge">
            {counter
              ? `counter${unit ? ` · ${unit}` : ''}`
              : `${habit.daily_goal} ${unit || '×'}/day · ${habit.weekly_target} d/wk`}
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
            {typingToday ? (
              <span className="today-count">
                <input
                  className="count-input"
                  type="number"
                  min={0}
                  step="any"
                  autoFocus
                  value={todayValue}
                  onChange={(e) => setTodayValue(e.target.value)}
                  onBlur={saveToday}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveToday();
                    if (e.key === 'Escape') setTypingToday(false);
                  }}
                />
                {!counter && <> / {habit.daily_goal}</>}
              </span>
            ) : (
              <button
                className={`today-count as-button${done ? ' done' : ''}`}
                style={done ? { color: habit.color } : undefined}
                title="Tap to type a value"
                onClick={() => {
                  setTodayValue(String(todayCount));
                  setTypingToday(true);
                }}
              >
                {counter
                  ? `${todayCount}${unit ? ` ${unit}` : ''} today`
                  : `${todayCount} / ${habit.daily_goal}${unit ? ` ${unit}` : ''} today `}
                {done && '✓'}
              </button>
            )}
            <button className="log-btn" onClick={() => onLog(habit, today, 1)}>+</button>
          </div>

          <ContributionGrid
            values={values}
            color={habit.color}
            outlineColor={habit.outline_color || undefined}
            weeks={weeks}
            weekAchieved={weekAchieved}
            onDayClick={openDayEditor}
          />

          {editingDay !== null && (
            <div className="day-editor">
              <span className="day-editor-date">{editingDay}</span>
              <input
                className="count-input"
                type="number"
                min={0}
                step="any"
                autoFocus
                value={dayValue}
                onChange={(e) => setDayValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') saveDay();
                  if (e.key === 'Escape') setEditingDay(null);
                }}
              />
              {unit && <span className="hint">{unit}</span>}
              <button className="mini" onClick={saveDay}>Save</button>
              <button
                className="mini secondary"
                onClick={() => {
                  onSet(habit, editingDay, 0);
                  setEditingDay(null);
                }}
              >
                Clear
              </button>
              <button className="mini secondary" onClick={() => setEditingDay(null)}>Cancel</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
