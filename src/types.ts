export interface Habit {
  id: string;
  user: string;
  name: string;
  kind?: 'habit' | 'counter'; // empty/legacy = habit; counter = goalless tracker

  color: string; // base hex color, shades derived from it
  outline_color: string; // weekly super-block outline; empty = same as color
  unit: string; // optional display unit for quantity habits, e.g. "steps", "hrs"
  daily_goal: number; // e.g. 3 = do it 3 times a day, or 8000 steps
  weekly_target: number; // days per week (1-7) hitting daily_goal = week achieved
  baseline: number; // lifetime total from before tracking started
  fun_factor: number; // units per 1 "fun equivalent" (e.g. 52600000 steps per Earth lap)
  fun_label: string; // e.g. "laps around the Earth"
  archived: boolean;
  created: string;
}

export interface Entry {
  id: string;
  user: string;
  habit: string;
  date: string; // YYYY-MM-DD
  count: number;
  source?: 'manual' | 'api' | 'import';
}

export type RangeDays = 91 | 182 | 364; // 13 / 26 / 52 whole weeks

export const isCounter = (h: Habit): boolean => h.kind === 'counter';
