export function toKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayKey(): string {
  return toKey(new Date());
}

/** Monday of the week containing d (weeks run Mon-Sun). */
export function startOfWeek(d: Date): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (out.getDay() + 6) % 7; // Mon=0 .. Sun=6
  out.setDate(out.getDate() - dow);
  return out;
}

export function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

/**
 * Build the grid: `weeks` columns of 7 days ending with the current week.
 * Returns columns oldest-first; each column is 7 date keys Mon-Sun.
 */
export function buildWeeks(weeks: number, now = new Date()): string[][] {
  const thisMonday = startOfWeek(now);
  const cols: string[][] = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const monday = addDays(thisMonday, -7 * w);
    cols.push(Array.from({ length: 7 }, (_, i) => toKey(addDays(monday, i))));
  }
  return cols;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Label a column with its month name when the month changes at that column. */
export function monthLabels(cols: string[][]): (string | null)[] {
  let prev = -1;
  return cols.map((col) => {
    const m = Number(col[0].slice(5, 7)) - 1;
    if (m !== prev) {
      prev = m;
      return MONTHS[m];
    }
    return null;
  });
}
