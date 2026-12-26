import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import {
  CHECK_MS,
  STALE_MS,
  createNotifier,
  getDueTime,
  formatContent,
} from '../notifications.ts';

type Shown = {
  options: { title: string; subtitle?: string; body: string };
  listeners: Map<string, () => void>;
  show: jest.Mock;
};

/** A notifier on fake timers whose notifications only record themselves. */
const setUp = (platform = 'win32') => {
  jest.useFakeTimers({ now: new Date('2026-11-16T08:00:00Z') });
  const shown: Shown[] = [];
  const onClick = jest.fn();
  const notifier = createNotifier({
    platform,
    onClick,
    createNotification: options => {
      const listeners = new Map<string, () => void>();
      const notification = {
        options,
        listeners,
        show: jest.fn(),
        on: (event: string, listener: () => void) => {
          listeners.set(event, listener);
        },
      };
      shown.push(notification);
      return notification;
    },
  });
  return { notifier, shown, onClick };
};

const content = {
  title: 'Homework 6',
  subtitle: 'Probability',
  body: 'Due in 1 hour',
  data: { type: 'assignment', id: 'a1' },
};

describe('getDueTime', () => {
  it('reads dates, intervals and right away', () => {
    expect(getDueTime(null, 1000)).toBeNull();
    expect(getDueTime({ channelId: 'content' }, 1000)).toBeNull();
    expect(getDueTime({ type: 'date', date: 5000 }, 1000)).toBe(5000);
    expect(getDueTime({ type: 'date', date: '2026-11-16T08:00:00Z' }, 0)).toBe(
      Date.parse('2026-11-16T08:00:00Z'),
    );
    expect(getDueTime({ type: 'date', date: 'nonsense' }, 0)).toBeNull();
    expect(getDueTime({ type: 'timeInterval', seconds: 60 }, 1000)).toBe(
      61_000,
    );
    expect(getDueTime({ type: 'daily' }, 1000)).toBeNull();
  });
});

describe('formatContent', () => {
  it('keeps the subtitle on macOS and puts the course first elsewhere', () => {
    expect(formatContent(content, 'darwin')).toEqual({
      title: 'Homework 6',
      subtitle: 'Probability',
      body: 'Due in 1 hour',
    });
    expect(formatContent(content, 'win32')).toEqual({
      title: 'Homework 6',
      body: 'Probability\nDue in 1 hour',
    });
    expect(formatContent(content, 'linux')).toEqual({
      title: 'Homework 6',
      body: 'Probability · Due in 1 hour',
    });
    expect(formatContent({}, 'linux')).toEqual({ title: '', body: '' });
  });

  it("joins the body's lines on Linux, whose banner shows one", () => {
    const lines = {
      title: 'Deadline Reminder',
      subtitle: 'Probability',
      body: 'Homework 6\nDue today at 23:59',
    };
    expect(formatContent(lines, 'win32').body).toBe(
      'Probability\nHomework 6\nDue today at 23:59',
    );
    expect(formatContent(lines, 'linux').body).toBe(
      'Probability · Homework 6 · Due today at 23:59',
    );
  });
});

describe('createNotifier', () => {
  it('posts right away without a trigger', () => {
    const { notifier, shown } = setUp();
    expect(notifier.schedule({ identifier: 'n', content, trigger: null })).toBe(
      'n',
    );
    expect(shown).toHaveLength(1);
    expect(shown[0].show).toHaveBeenCalled();
    expect(shown[0].options.body).toBe('Probability\nDue in 1 hour');
    expect(notifier.list()).toEqual([]);
  });

  it('refuses a request without an identifier', () => {
    const { notifier } = setUp();
    expect(() => notifier.schedule({} as never)).toThrow('identifier');
  });

  it('keeps a reminder until its time, checking at least every minute', () => {
    const { notifier, shown } = setUp();
    const at = Date.now() + 90 * 60 * 1000;
    notifier.schedule({
      identifier: 'r',
      content,
      trigger: { type: 'date', date: at },
    });
    expect(notifier.list()).toEqual([
      { identifier: 'r', content, trigger: { type: 'date', value: at } },
    ]);
    jest.advanceTimersByTime(CHECK_MS);
    expect(shown).toHaveLength(0);
    jest.advanceTimersByTime(90 * 60 * 1000 - CHECK_MS);
    expect(shown).toHaveLength(1);
    expect(notifier.list()).toEqual([]);
  });

  it('replaces a reminder scheduled again, and cancels one', () => {
    const { notifier, shown } = setUp();
    const trigger = { type: 'timeInterval', seconds: 60 };
    notifier.schedule({ identifier: 'r', content, trigger });
    notifier.schedule({
      identifier: 'r',
      content: { ...content, body: 'Changed' },
      trigger,
    });
    notifier.schedule({ identifier: 'other', content, trigger });
    expect(notifier.list().map(n => n.content.body)).toEqual([
      'Changed',
      'Due in 1 hour',
    ]);
    notifier.cancel('other');
    jest.advanceTimersByTime(60_000);
    expect(shown.map(n => n.options.body)).toEqual(['Probability\nChanged']);
  });

  it('posts a reminder the computer slept through, unless it is stale', () => {
    const { notifier, shown } = setUp();
    notifier.schedule({
      identifier: 'soon',
      content,
      trigger: { type: 'timeInterval', seconds: 60 },
    });
    notifier.schedule({
      identifier: 'stale',
      content: { ...content, body: 'Stale' },
      trigger: { type: 'timeInterval', seconds: 120 },
    });
    // Asleep: the clock moves on but the timers don't run.
    jest.setSystemTime(Date.now() + 120_000 + STALE_MS + 1);
    jest.spyOn(Date, 'now');
    notifier.check();
    expect(shown).toHaveLength(0);
    expect(notifier.list()).toEqual([]);
  });

  it('posts what came due when checked after waking', () => {
    const { notifier, shown } = setUp();
    notifier.schedule({
      identifier: 'r',
      content,
      trigger: { type: 'timeInterval', seconds: 60 },
    });
    jest.setSystemTime(Date.now() + 10 * 60_000);
    notifier.check();
    expect(shown).toHaveLength(1);
  });

  it('tells which notification was clicked, and forgets closed ones', () => {
    const { notifier, shown, onClick } = setUp();
    const request = { identifier: 'n', content, trigger: null };
    notifier.schedule(request);
    shown[0].listeners.get('click')!();
    expect(onClick).toHaveBeenCalledWith(request);
    notifier.schedule({ ...request, identifier: 'm' });
    expect(() => shown[1].listeners.get('close')!()).not.toThrow();
    expect(() => shown[1].listeners.get('failed')!()).not.toThrow();
  });

  // Electron drops the click of a notification that was garbage-collected.
  it.each([
    { reason: 'timedOut', kept: true },
    { reason: 'userCanceled', kept: false },
  ])(
    'keeps a notification for its click after closing: $reason, $kept',
    async ({ reason, kept }) => {
      setFlagsFromString('--expose-gc');
      const collectGarbage = runInNewContext('gc') as () => void;
      type Listener = (details?: { reason?: string }) => void;
      let posted: WeakRef<{ listeners: Map<string, Listener> }> | undefined;
      const onClick = jest.fn();
      const notifier = createNotifier({
        platform: 'win32',
        onClick,
        createNotification: () => {
          const listeners = new Map<string, Listener>();
          const notification = {
            listeners,
            show: () => {},
            on: (event: string, listener: Listener) => {
              listeners.set(event, listener);
            },
          };
          posted = new WeakRef(notification);
          return notification;
        },
      });
      const request = { identifier: 'n', content, trigger: null };
      notifier.schedule(request);
      posted?.deref()?.listeners.get('close')?.({ reason });
      // A WeakRef keeps what it was asked for until the current job ends.
      await new Promise(resolve => setImmediate(resolve));
      collectGarbage();

      posted?.deref()?.listeners.get('click')?.();
      expect(onClick.mock.calls).toEqual(kept ? [[request]] : []);
    },
  );

  it('drops every reminder on clear', () => {
    const { notifier, shown } = setUp('darwin');
    notifier.schedule({
      identifier: 'r',
      content,
      trigger: { type: 'timeInterval', seconds: 60 },
    });
    notifier.clear();
    jest.advanceTimersByTime(120_000);
    expect(shown).toHaveLength(0);
  });
});
