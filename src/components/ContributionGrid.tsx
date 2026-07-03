import { useEffect, useMemo, useRef } from 'react';
import { buildWeeks, monthLabels, todayKey } from '../lib/dates';

export interface DayValue {
  /** 0..1+ completion ratio for the day (>=1 means daily goal met) */
  ratio: number;
  /** tooltip detail, e.g. "2 / 3" */
  label?: string;
}

interface Props {
  /** date key (YYYY-MM-DD) -> value */
  values: Record<string, DayValue>;
  /** base color; shades are derived by mixing toward the cell background */
  color: string;
  /** weekly super-block outline color; defaults to the base color */
  outlineColor?: string;
  weeks: number;
  /**
   * Given the 7 date keys of a completed week, return true if the weekly
   * target was achieved. Achieved weeks get an outline that merges across
   * consecutive achieved weeks ("super block") and breaks on missed weeks.
   */
  weekAchieved?: (days: string[]) => boolean;
  /** When set, past/today cells become tappable (edit that day's count). */
  onDayClick?: (date: string) => void;
}

function level(ratio: number): number {
  if (ratio <= 0) return 0;
  if (ratio >= 1) return 4;
  if (ratio > 0.66) return 3;
  if (ratio > 0.33) return 2;
  return 1;
}

export default function ContributionGrid({ values, color, outlineColor, weeks, weekAchieved, onDayClick }: Props) {
  const cols = useMemo(() => buildWeeks(weeks), [weeks]);
  const labels = useMemo(() => monthLabels(cols), [cols]);
  const today = todayKey();
  const scrollRef = useRef<HTMLDivElement>(null);

  // Land on the most recent weeks when the grid overflows (mobile)
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [weeks]);

  // Weekly achievement per column. The current (last) week counts as achieved
  // only once the target is already met — it can still join the streak early.
  const achieved = cols.map((days) => (weekAchieved ? weekAchieved(days) : false));

  return (
    <div className="grid-scroll" ref={scrollRef}>
      <div
        className="grid"
        style={{ '--habit-color': color, '--outline-color': outlineColor || color } as React.CSSProperties}
      >
        <div className="grid-months">
          {labels.map((l, i) => (
            <span key={i} className="grid-month">{l ?? ''}</span>
          ))}
        </div>
        <div className="grid-weeks">
          {cols.map((days, i) => {
            const cls = ['grid-week'];
            if (achieved[i]) {
              cls.push('wk-hit');
              if (!achieved[i - 1]) cls.push('wk-start');
              if (!achieved[i + 1]) cls.push('wk-end');
            }
            return (
              <div key={days[0]} className={cls.join(' ')}>
                {days.map((d) => {
                  const v = values[d];
                  const future = d > today;
                  const clickable = !future && !!onDayClick;
                  return (
                    <div
                      key={d}
                      className={`cell lv${future ? 0 : level(v?.ratio ?? 0)}${future ? ' cell-future' : ''}${d === today ? ' cell-today' : ''}${clickable ? ' cell-clickable' : ''}`}
                      title={`${d}${v?.label ? ` — ${v.label}` : ''}`}
                      onClick={clickable ? () => onDayClick(d) : undefined}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
