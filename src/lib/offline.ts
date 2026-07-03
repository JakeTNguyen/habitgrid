import { ClientResponseError } from 'pocketbase';
import type { Entry, Habit } from '../types';

const CACHE_KEY = 'habitgrid_cache_v1';
const PENDING_KEY = 'habitgrid_pending_v1';

export interface CacheShape {
  habits: Habit[];
  entries: Record<string, Entry>; // "habitId|date" -> Entry
}

/** Queued write for when the server is unreachable. Last write per day wins. */
export interface PendingOp {
  habit: string;
  date: string;
  count: number;
}

export function loadCache(): CacheShape | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as CacheShape) : null;
  } catch {
    return null;
  }
}

export function saveCache(cache: CacheShape): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // storage full/unavailable — cache is best-effort
  }
}

export function clearCache(): void {
  localStorage.removeItem(CACHE_KEY);
  localStorage.removeItem(PENDING_KEY);
}

export function loadPending(): Record<string, PendingOp> {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    return raw ? (JSON.parse(raw) as Record<string, PendingOp>) : {};
  } catch {
    return {};
  }
}

export function savePending(pending: Record<string, PendingOp>): void {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  } catch {
    // ignore
  }
}

/**
 * True when the failure means "server unreachable / temporarily broken" rather
 * than a definitive API rejection. Behind a proxy (Vite dev, nginx/Caddy in
 * prod) a downed PocketBase surfaces as 500/502/504 — those must queue and
 * retry, not drop. Only 4xx responses are treated as permanent.
 */
export function isNetworkError(err: unknown): boolean {
  if (err instanceof ClientResponseError) return err.status === 0 || err.status >= 500;
  return err instanceof TypeError; // fetch network failure
}
