export interface Habit {
  id: string;
  user: string;
  name: string;
  color: string; // base hex color, shades derived from it
  unit: string; // optional display unit for quantity habits, e.g. "steps", "hrs"
  daily_goal: number; // e.g. 3 = do it 3 times a day, or 8000 steps
  weekly_target: number; // days per week (1-7) hitting daily_goal = week achieved
  archived: boolean;
  created: string;
}

export interface Entry {
  id: string;
  user: string;
  habit: string;
  date: string; // YYYY-MM-DD
  count: number;
}

export type RangeDays = 91 | 182 | 364; // 13 / 26 / 52 whole weeks
