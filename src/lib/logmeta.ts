import { pb } from './pb';

const EVENTS_KEY = 'habitgrid_events_v1';
const LOC_KEY = 'habitgrid_capture_location';

export interface LogEventDraft {
  habit: string;
  date: string;
  delta: number;
  count_after: number;
  ts: string;
  tz: string;
  device: string;
  ua: string;
  standalone: boolean;
  online: boolean;
  lat?: number;
  lon?: number;
  source: 'manual';
}

export function locationEnabled(): boolean {
  return localStorage.getItem(LOC_KEY) === '1';
}

export function setLocationEnabled(v: boolean): void {
  if (v) localStorage.setItem(LOC_KEY, '1');
  else localStorage.removeItem(LOC_KEY);
}

export function deviceSummary(): string {
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad/.test(ua)
        ? 'iOS'
        : /Mac/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Other';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Other';
  const pwa = window.matchMedia('(display-mode: standalone)').matches;
  return `${os} · ${browser}${pwa ? ' · PWA' : ''}`;
}

/** Local time with UTC offset, e.g. 2026-07-03T22:41:09-05:00 */
function isoWithOffset(d = new Date()): string {
  const pad = (n: number) => String(Math.abs(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.floor(off / 60))}:${pad(off % 60)}`
  );
}

function collectMeta() {
  return {
    ts: isoWithOffset(),
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
    device: deviceSummary(),
    ua: navigator.userAgent.slice(0, 400),
    standalone: window.matchMedia('(display-mode: standalone)').matches,
    online: navigator.onLine,
  };
}

/** Coarse (~1km rounded) position, only when the user opted in. Never blocks. */
async function maybeLocation(): Promise<{ lat: number; lon: number } | null> {
  if (!locationEnabled() || !('geolocation' in navigator)) return null;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 3000);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timer);
        resolve({
          lat: Math.round(pos.coords.latitude * 100) / 100,
          lon: Math.round(pos.coords.longitude * 100) / 100,
        });
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { maximumAge: 600_000, timeout: 2500 },
    );
  });
}

function loadQueue(): LogEventDraft[] {
  try {
    return JSON.parse(localStorage.getItem(EVENTS_KEY) ?? '[]') as LogEventDraft[];
  } catch {
    return [];
  }
}

function saveQueue(q: LogEventDraft[]): void {
  try {
    localStorage.setItem(EVENTS_KEY, JSON.stringify(q.slice(-500)));
  } catch {
    // storage full — metadata is best-effort
  }
}

let flushing = false;

/** Push queued events to the server; stops quietly while offline. */
export async function flushEvents(): Promise<void> {
  if (flushing || !pb.authStore.isValid) return;
  flushing = true;
  try {
    let q = loadQueue();
    while (q.length > 0) {
      try {
        await pb.collection('log_events').create({ ...q[0], user: pb.authStore.model?.id });
      } catch (err) {
        const status = (err as { status?: number }).status ?? 0;
        if (status === 0 || status >= 500) return; // still unreachable — retry later
        // 4xx: drop the bad event so the queue doesn't jam
      }
      q = q.slice(1);
      saveQueue(q);
    }
  } finally {
    flushing = false;
  }
}

/** Queue a metadata event for a log action. Fire-and-forget. */
export async function recordLogEvent(
  habitId: string,
  date: string,
  delta: number,
  countAfter: number,
): Promise<void> {
  const meta = collectMeta();
  const loc = await maybeLocation();
  const evt: LogEventDraft = {
    habit: habitId,
    date,
    delta,
    count_after: countAfter,
    ...meta,
    ...(loc ?? {}),
    source: 'manual',
  };
  const q = loadQueue();
  q.push(evt);
  saveQueue(q);
  void flushEvents();
}
