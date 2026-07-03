import { useEffect, useRef, useState } from 'react';
import { pb } from './pb';
import type { Entry } from '../types';
import type { EntryLite } from './stats';

/**
 * Full entry history grouped by habit id. Falls back to the in-memory
 * last-year cache when the server is unreachable (partial = true).
 */
export function useAllEntries(fallbackEntries: Record<string, Entry>) {
  const [byHabit, setByHabit] = useState<Record<string, EntryLite[]> | null>(null);
  const [partial, setPartial] = useState(false);
  const fetchedRef = useRef(false);

  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;
    const group = (list: { habit: string; date: string; count: number }[]) => {
      const out: Record<string, EntryLite[]> = {};
      for (const e of list) (out[e.habit] ??= []).push({ date: e.date, count: e.count });
      return out;
    };
    (async () => {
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

  return { byHabit, partial };
}
