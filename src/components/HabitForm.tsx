import { useState } from 'react';
import type { Habit } from '../types';

export const SWATCHES = ['#39d353', '#4493f8', '#a371f7', '#f778ba', '#f85149', '#ffa657', '#e3b341', '#2dd4bf'];

export interface HabitFormData {
  name: string;
  kind: 'habit' | 'counter';
  color: string;
  outline_color: string; // '' = same as color
  unit: string;
  daily_goal: number;
  weekly_target: number;
  baseline: number;
  fun_factor: number;
  fun_label: string;
}

interface Props {
  initial?: Habit;
  defaultKind?: 'habit' | 'counter';
  onSave: (data: HabitFormData) => Promise<void>;
  onCancel: () => void;
}

export default function HabitForm({ initial, defaultKind, onSave, onCancel }: Props) {
  const [name, setName] = useState(initial?.name ?? '');
  const [kind, setKind] = useState<'habit' | 'counter'>(
    initial ? (initial.kind === 'counter' ? 'counter' : 'habit') : defaultKind ?? 'habit',
  );
  const [color, setColor] = useState(initial?.color ?? SWATCHES[0]);
  const [outlineColor, setOutlineColor] = useState(initial?.outline_color ?? '');
  const [unit, setUnit] = useState(initial?.unit ?? '');
  const [dailyGoal, setDailyGoal] = useState(initial?.daily_goal ?? 1);
  const [weeklyTarget, setWeeklyTarget] = useState(initial?.weekly_target ?? 7);
  const [baseline, setBaseline] = useState(initial?.baseline ?? 0);
  const [funFactor, setFunFactor] = useState(initial?.fun_factor ?? 0);
  const [funLabel, setFunLabel] = useState(initial?.fun_label ?? '');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await onSave({
        name: name.trim(),
        kind,
        color,
        outline_color: outlineColor,
        unit: unit.trim(),
        daily_goal: dailyGoal,
        weekly_target: weeklyTarget,
        baseline,
        fun_factor: funFactor,
        fun_label: funLabel.trim(),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="habit-form" onSubmit={submit}>
      <input
        placeholder={kind === 'counter' ? 'Counter name (e.g. Beers)' : 'Habit name'}
        value={name}
        onChange={(e) => setName(e.target.value)}
        required
        autoFocus
      />
      <div className="kind-toggle">
        <button
          type="button"
          className={kind === 'habit' ? 'active' : ''}
          onClick={() => setKind('habit')}
        >
          Habit <span className="hint">goals &amp; streaks</span>
        </button>
        <button
          type="button"
          className={kind === 'counter' ? 'active' : ''}
          onClick={() => setKind('counter')}
        >
          Counter <span className="hint">just track a number</span>
        </button>
      </div>
      <div className="form-row">
        {kind === 'habit' && (
          <label>
            Daily goal
            <input
              type="number"
              min={0.1}
              step="any"
              value={dailyGoal}
              onChange={(e) => setDailyGoal(Number(e.target.value))}
            />
          </label>
        )}
        <label>
          Unit
          <input
            className="unit-input"
            placeholder={kind === 'counter' ? 'beers' : 'times'}
            maxLength={20}
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
          />
          <span className="hint">e.g. steps, hrs</span>
        </label>
        {kind === 'habit' && (
          <label>
            Weekly target
            <input
              type="number"
              min={1}
              max={7}
              value={weeklyTarget}
              onChange={(e) => setWeeklyTarget(Number(e.target.value))}
            />
            <span className="hint">days per week</span>
          </label>
        )}
      </div>
      <div className="swatches">
        {SWATCHES.map((c) => (
          <button
            key={c}
            type="button"
            className={`swatch${c === color ? ' selected' : ''}`}
            style={{ background: c }}
            onClick={() => setColor(c)}
            aria-label={`color ${c}`}
          />
        ))}
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          title="Custom color"
        />
      </div>
      {kind === 'habit' && (
        <div className="swatches outline-swatches">
          <span className="hint">Weekly outline</span>
          <button
            type="button"
            className={`swatch swatch-auto${outlineColor === '' ? ' selected' : ''}`}
            onClick={() => setOutlineColor('')}
            title="Same as base color"
          >
            auto
          </button>
          {SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              className={`swatch${c === outlineColor ? ' selected' : ''}`}
              style={{ background: c }}
              onClick={() => setOutlineColor(c)}
              aria-label={`outline color ${c}`}
            />
          ))}
          <input
            type="color"
            value={outlineColor || color}
            onChange={(e) => setOutlineColor(e.target.value)}
            title="Custom outline color"
          />
        </div>
      )}
      <details className="form-advanced" open={!!(initial && (initial.baseline || initial.fun_factor))}>
        <summary>Stats options</summary>
        <div className="form-row">
          <label>
            Starting total
            <input
              type="number"
              min={0}
              step="any"
              value={baseline}
              onChange={(e) => setBaseline(Number(e.target.value))}
            />
            <span className="hint">before HabitGrid</span>
          </label>
        </div>
        <div className="form-row">
          <label>
            1
            <input
              className="unit-input"
              placeholder="lap around the Earth"
              maxLength={60}
              value={funLabel}
              onChange={(e) => setFunLabel(e.target.value)}
            />
            =
            <input
              type="number"
              min={0}
              step="any"
              value={funFactor}
              onChange={(e) => setFunFactor(Number(e.target.value))}
            />
            <span className="hint">{unit || 'units'} (fun equivalence on the stats page)</span>
          </label>
        </div>
      </details>
      <div className="form-actions">
        <button type="submit" disabled={busy}>{initial ? 'Save' : 'Add habit'}</button>
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
