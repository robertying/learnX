import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { persistStorage } from 'data/storage';
import storeVersions from 'data/storeVersions.json';
import type { ContentListName } from 'data/types/state';
import type { LoginFailure } from 'helpers/errors';

export const SYNC_LOG_KEY = 'syncLog';

/** Enough to see how long syncs take over a few days. */
const MAX_RUNS = 20;

/**
 * What started a sync: the `system`'s background task (iOS and Android),
 * learnX's own `timer`, menu bar or tray (the Mac and the Electron app), or a
 * `manual` run from a debug build.
 */
export type SyncTrigger = 'system' | 'timer' | 'manual';

/**
 * Why a sync was skipped, unless it stopped early (`SyncRun['stopped']`):
 * there is no saved login (`loggedOut`), no semester or courses to fetch are
 * known yet (`noCourses`), or the login failed, and how.
 */
export type SkipReason = 'loggedOut' | 'noCourses' | LoginFailure;

/** One run of background sync. */
export interface SyncRun {
  /** When it started, in ms since the epoch. */
  startedAt: number;
  /** How long it took, in ms, wall clock, from start to the run's end. */
  duration: number;
  status: 'skipped' | 'failed' | 'synced';
  /** Why it was skipped. */
  reason?: SkipReason;
  /** How long the login (or the check that the session is good) took, in ms. */
  loginMs?: number;
  /** Courses whose list came back, of those it tried, per list. */
  courses?: Record<ContentListName, { fetched: number; total: number }>;
  /**
   * Why it stopped before the login or every course came back: it ran out of
   * `time`, or the `app` opened, whose own fetches take over.
   */
  stopped?: 'time' | 'app';
  /**
   * The longest time, in ms, that JS didn't run at all (`watchStalls`): the
   * system froze or suspended the app for that part of `duration`.
   */
  stalledMs?: number;
  /** Started by hand in a debug build (`SyncTrigger`'s `manual`). */
  manual?: boolean;
}

/** The latest background syncs, oldest first. */
export const useSyncLogStore = create<{ runs: SyncRun[] }>()(
  persist(() => ({ runs: [] as SyncRun[] }), {
    name: SYNC_LOG_KEY,
    version: storeVersions[SYNC_LOG_KEY],
    storage: persistStorage,
  }),
);

export const addSyncRun = (run: SyncRun) => {
  useSyncLogStore.setState(state => ({
    runs: [...state.runs, run].slice(-MAX_RUNS),
  }));
};

export const resetSyncLog = () => {
  useSyncLogStore.setState({ runs: [] });
};

const formatSeconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/**
 * Stalls shorter than this are the timers' own jitter, not worth a mention.
 */
const NOTABLE_STALL_MS = 2_000;

/** One line for a run, e.g. `synced in 12.3 s, assignments 6/8, out of time`. */
export const describeSyncRun = (run: SyncRun) => {
  const parts = [`${run.status} in ${formatSeconds(run.duration)}`];
  if (run.reason) {
    parts.push(run.reason);
  }
  if (run.loginMs !== undefined) {
    parts.push(`login ${formatSeconds(run.loginMs)}`);
  }
  if (run.courses) {
    for (const [name, { fetched, total }] of Object.entries(run.courses)) {
      if (fetched < total) {
        parts.push(`${name} ${fetched}/${total}`);
      }
    }
  }
  if (run.stopped === 'time') {
    parts.push('out of time');
  } else if (run.stopped === 'app') {
    parts.push('app opened');
  }
  if ((run.stalledMs ?? 0) >= NOTABLE_STALL_MS) {
    parts.push(`stalled ${formatSeconds(run.stalledMs!)}`);
  }
  return parts.join(', ');
};

/**
 * A run as a `background_sync` Firebase Analytics event: what started it, how
 * it ended, why it stopped early and why it was skipped (`none` if it didn't
 * or wasn't), how long it and the login took, the longest time it was frozen,
 * and the share of courses that came back over all lists.
 */
export const buildSyncRunEvent = (run: SyncRun, trigger: SyncTrigger) => {
  const event: Record<string, string | number> = {
    trigger,
    status: run.status,
    stopped: run.stopped ?? 'none',
    reason: run.reason ?? 'none',
    duration_ms: run.duration,
    stalled_ms: run.stalledMs ?? 0,
  };
  if (run.loginMs !== undefined) {
    event.login_ms = run.loginMs;
  }
  if (run.courses) {
    const lists = Object.values(run.courses);
    const total = lists.reduce((sum, list) => sum + list.total, 0);
    const fetched = lists.reduce((sum, list) => sum + list.fetched, 0);
    if (total > 0) {
      event.fetched_percent = Math.round((fetched / total) * 100);
    }
  }
  return event;
};
