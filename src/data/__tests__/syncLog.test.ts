import { type SyncRun, describeSyncRun, buildSyncRunEvent } from 'data/syncLog';

const run: SyncRun = {
  startedAt: 0,
  duration: 20_100,
  status: 'synced',
  loginMs: 4_200,
  courses: {
    assignments: { fetched: 6, total: 6 },
    notices: { fetched: 3, total: 6 },
    files: { fetched: 0, total: 6 },
  },
  stopped: 'time',
  stalledMs: 0,
};

describe('describeSyncRun', () => {
  it('says how long the run and its login took, and what was left', () => {
    expect(describeSyncRun(run)).toBe(
      'synced in 20.1 s, login 4.2 s, notices 3/6, files 0/6, out of time',
    );
  });

  it('says when the app opened, and a stall worth noting', () => {
    expect(
      describeSyncRun({
        startedAt: 0,
        duration: 125_000,
        status: 'failed',
        stopped: 'app',
        stalledMs: 120_000,
      }),
    ).toBe('failed in 125.0 s, app opened, stalled 120.0 s');
  });

  it('leaves out a stall as short as timer jitter', () => {
    expect(
      describeSyncRun({
        startedAt: 0,
        duration: 1_000,
        status: 'skipped',
        reason: 'offline',
        stalledMs: 300,
      }),
    ).toBe('skipped in 1.0 s, offline');
  });
});

describe('buildSyncRunEvent', () => {
  it('has the run’s numbers and the share of courses that came back', () => {
    expect(buildSyncRunEvent(run, 'system')).toEqual({
      trigger: 'system',
      status: 'synced',
      stopped: 'time',
      reason: 'none',
      duration_ms: 20_100,
      login_ms: 4_200,
      stalled_ms: 0,
      fetched_percent: 50,
    });
  });

  it('says why a run was skipped, or that it didn’t stop early', () => {
    expect(
      buildSyncRunEvent(
        { startedAt: 0, duration: 5, status: 'skipped', reason: 'offline' },
        'timer',
      ),
    ).toEqual({
      trigger: 'timer',
      status: 'skipped',
      stopped: 'none',
      reason: 'offline',
      duration_ms: 5,
      stalled_ms: 0,
    });
  });
});
