import { type ComponentType, createElement } from 'react';
import { Settings } from 'react-native';
import {
  type MockFailure,
  type MockLatency,
  type MockSessionExpiry,
  setMockClassStartsIn,
  setMockNetworkConfig,
  setMockNewNotice,
  setMockScale,
} from 'data/mockSource';
import type { MockScale } from 'data/mockScale';
import { setOtaAwayMs } from 'services/ota';
import env from 'helpers/env';
import { isApple } from 'helpers/platform';
import type { WindowProps } from 'hooks/useWindow';

/**
 * Launch arguments that set up the app for a test run, e.g. Maestro's
 * `launchApp: { arguments: { mockLatency: none } }`. iOS reads them from the
 * launch arguments (`-mockLatency none`, through NSUserDefaults); Android
 * passes the launch intent's extras as the root component's initial props
 * (MainActivity), in debug and E2E builds only.
 */
export interface LaunchOptions {
  /** The emulated server's latency for a mock account. */
  mockLatency?: unknown;
  /**
   * How the emulated server fails for a mock account (`offline`,
   * `serverError`, `untrustedDevice`, `timeout`, `quickTimeout`), so flows
   * can reach the error states.
   */
  mockFailure?: unknown;
  /**
   * Whether the emulated server rejects logins for a mock account, as if the
   * password had changed: `true` for every one, or a count for the next so
   * many (`2`: the launch login and one more).
   */
  mockLoginFails?: unknown;
  /**
   * What happens to the emulated session after the launch login (`renews`,
   * `passwordChanged`; see `MockNetworkConfig.sessionExpiry`).
   */
  mockSessionExpiry?: unknown;
  /**
   * `large` grows the mock account's semester to a busy real one (more
   * courses, hundreds of items, long notices) for performance runs
   * (`data/mockScale`); `normal` is the default.
   */
  mockScale?: unknown;
  /**
   * `true` shows what the app keeps as JSON in place of the app, for the
   * upgrade test (`screens/StoreReport`, mock account only).
   */
  storeReport?: unknown;
  /**
   * A test login: typing this username signs in with `liveFingerprint`
   * instead of opening the SSO page, which adds a device each time. The live
   * test account (`scripts/e2e/e2e.sh --live`) passes the fingerprint of an
   * earlier SSO login; the login check flow passes an account that doesn't
   * exist. Only debug builds and E2E builds (TEST_LOGIN) take them.
   */
  liveUsername?: unknown;
  liveFingerprint?: unknown;
  /**
   * A notification to post once logged in, for the notification flows
   * (`.maestro/12-notification-actions.yaml`,
   * `.maestro/13-notification-taps.yaml`): `<type>:<id>[,<id>…]` posts a
   * new-content notification for those cached items (one item: Favorite and
   * Archive; several: Archive All), `reminder:<assignment id>` a deadline
   * reminder (Remind Later and Archive). Only debug and E2E builds take it.
   */
  postNotification?: unknown;
  /**
   * `true` makes the emulated server publish a new notice once the app has
   * left the foreground, so the next background sync or refresh finds it
   * (`setMockNewNotice`), for the background sync tests
   * (`.maestro/15-background-sync.yaml`, the Mac's `MenuBarUITests`). Only
   * debug and E2E builds take it.
   */
  mockNewNotice?: unknown;
  /**
   * How many minutes after the launch an extra class starts in the emulated
   * server's calendar (`setMockClassStartsIn`), for the class Live Activity's
   * test at any time of day (`LiveActivityUITests`). Only debug and E2E
   * builds take it.
   */
  mockClassStartsIn?: unknown;
  /** How many classes `mockClassStartsIn` adds, starting together; one if unset. */
  mockClassCount?: unknown;
  /**
   * How long (ms) the app has to have been in the background before coming
   * back starts a downloaded update, in place of ten minutes (`setOtaAwayMs`),
   * for `.maestro/ota/update-and-rollback.yaml`. Only debug and E2E builds
   * take it.
   */
  otaAwayMs?: unknown;
  /**
   * A moment (ISO 8601) the app's clock starts from, so Today shows the same
   * classes in every set of store screenshots and every test run. The
   * clock keeps running from there. Only debug and E2E builds take it.
   */
  mockClock?: unknown;
}

export interface LiveLogin {
  username: string;
  fingerPrint: string;
}

let liveLogin: LiveLogin | undefined;

/** The live test login from the launch arguments, if any. */
export const getLiveLogin = () => liveLogin;

let launchNotification: string | undefined;

/**
 * The notification the launch arguments ask to post (`postNotification`),
 * once: later calls return nothing.
 */
export const takeLaunchNotification = () => {
  const spec = launchNotification;
  launchNotification = undefined;
  return spec;
};

const latencies = new Set<unknown>(['none', 'normal', 'slow']);

const isLatency = (value: unknown): value is MockLatency =>
  latencies.has(value);

const scales = new Set<unknown>(['normal', 'large']);

const isScale = (value: unknown): value is MockScale => scales.has(value);

const failures = new Set<unknown>([
  'none',
  'offline',
  'serverError',
  'oneCourse',
  'untrustedDevice',
  'timeout',
  'quickTimeout',
]);

const isFailure = (value: unknown): value is MockFailure => failures.has(value);

const expiries = new Set<unknown>(['none', 'renews', 'passwordChanged']);

const isExpiry = (value: unknown): value is MockSessionExpiry =>
  expiries.has(value);

/**
 * `true`, `false` or a whole count, as a value or a string (NSUserDefaults
 * reads `-mockLoginFails 2` as "2"; Android passes strings only).
 */
const readLoginFails = (value: unknown): boolean | number | undefined => {
  if (value === true || value === 'true') {
    return true;
  }
  if (value === false || value === 'false') {
    return false;
  }
  const count =
    typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof count === 'number' && Number.isInteger(count) && count >= 0
    ? count
    : undefined;
};

const read = (key: keyof LaunchOptions, initialProps?: LaunchOptions) =>
  isApple() ? (Settings.get(key) as unknown) : initialProps?.[key];

/**
 * Moves the JS clock (`Date.now()` and `new Date()`) so it reads `moment` now
 * and runs on from there. Native code keeps the real clock.
 */
export const pinClock = (moment: number) => {
  const RealDate = Date;
  const offset = moment - RealDate.now();
  const getNow = () => RealDate.now() + offset;
  function PinnedDate(this: unknown, ...args: unknown[]) {
    if (!new.target) {
      return new RealDate(getNow()).toString();
    }
    return args.length === 0
      ? new RealDate(getNow())
      : new (RealDate as unknown as new (...a: unknown[]) => Date)(...args);
  }
  PinnedDate.prototype = RealDate.prototype;
  PinnedDate.now = getNow;
  PinnedDate.parse = RealDate.parse;
  PinnedDate.UTC = RealDate.UTC;
  globalThis.Date = PinnedDate as unknown as DateConstructor;
};

/**
 * Applies the launch arguments; unknown values are ignored. Returns whether
 * the store report replaces the app.
 */
export const applyLaunchOptions = (initialProps?: LaunchOptions) => {
  const mockLatency = read('mockLatency', initialProps);
  if (isLatency(mockLatency)) {
    setMockNetworkConfig({ latency: mockLatency });
  }
  const mockFailure = read('mockFailure', initialProps);
  if (isFailure(mockFailure)) {
    setMockNetworkConfig({ failure: mockFailure });
  }
  const loginFails = readLoginFails(read('mockLoginFails', initialProps));
  if (loginFails !== undefined) {
    setMockNetworkConfig({ loginFails });
  }
  const sessionExpiry = read('mockSessionExpiry', initialProps);
  if (isExpiry(sessionExpiry)) {
    setMockNetworkConfig({ sessionExpiry });
  }
  const mockScale = read('mockScale', initialProps);
  if (isScale(mockScale)) {
    setMockScale(mockScale);
  }

  if (__DEV__ || env.TEST_LOGIN) {
    const username = read('liveUsername', initialProps);
    const fingerPrint = read('liveFingerprint', initialProps);
    liveLogin =
      typeof username === 'string' &&
      username &&
      typeof fingerPrint === 'string' &&
      fingerPrint
        ? { username, fingerPrint }
        : undefined;
    const notification = read('postNotification', initialProps);
    launchNotification =
      typeof notification === 'string' && notification
        ? notification
        : undefined;
    // NSUserDefaults reads `-mockNewNotice true` as the string.
    const newNotice = read('mockNewNotice', initialProps);
    if (newNotice === true || newNotice === 'true') {
      setMockNewNotice(true);
    }
    // A string on both platforms (Android's launch extras are strings).
    const away = read('otaAwayMs', initialProps);
    const otaAway =
      typeof away === 'string' && away.trim() ? Number(away) : NaN;
    if (Number.isFinite(otaAway) && otaAway >= 0) {
      setOtaAwayMs(otaAway);
    }
    const clock = read('mockClock', initialProps);
    const moment = typeof clock === 'string' ? Date.parse(clock) : NaN;
    if (!Number.isNaN(moment)) {
      pinClock(moment);
    }
    // After the clock, which the class's start is worked out from.
    const startsIn = read('mockClassStartsIn', initialProps);
    const minutes =
      typeof startsIn === 'string' && startsIn.trim() ? Number(startsIn) : NaN;
    if (Number.isFinite(minutes) && minutes > 0) {
      const count = Number(read('mockClassCount', initialProps));
      setMockClassStartsIn(
        minutes,
        Number.isInteger(count) && count > 0 ? count : undefined,
      );
    }
  }

  // NSUserDefaults reads `-storeReport true` as the string.
  const storeReport = read('storeReport', initialProps);
  return { storeReport: storeReport === true || storeReport === 'true' };
};

/**
 * `learnx://mock-network?latency=slow` (and `failure=…`) sets the mock
 * account's emulated server while the app runs, as Network Emulation does.
 * A test that needs a slow request launches with none, so the launch's login
 * and catch-up are over at once, then slows the requests it starts itself
 * (`TodayUITests`). Only debug and E2E builds take it. Returns whether the
 * link was one.
 */
export const applyMockNetworkLink = (url: string) => {
  const match = /^learnx:\/\/mock-network\?(.*)$/i.exec(url);
  if (!match || !(__DEV__ || env.TEST_LOGIN)) {
    return false;
  }
  for (const pair of match[1].split('&')) {
    const [key, value] = pair.split('=');
    if (key === 'latency' && isLatency(value)) {
      setMockNetworkConfig({ latency: value });
    } else if (key === 'failure' && isFailure(value)) {
      setMockNetworkConfig({ failure: value });
    }
  }
  return true;
};

/**
 * The root component: applies the launch arguments before the app first
 * renders, so they're in place before the saved login is used. Only once, so
 * a later change (e.g. from the Debug page) sticks.
 */
export const withLaunchOptions = (App: ComponentType<WindowProps>) => {
  let Root: ComponentType<WindowProps> | null = null;
  return (initialProps: LaunchOptions & WindowRootProps) => {
    if (!Root) {
      Root = applyLaunchOptions(initialProps).storeReport
        ? // Loaded only for it, so a normal launch never does.
          (require('screens/StoreReport') as { default: ComponentType }).default
        : App;
    }
    // Each window on iPad and Mac is a root of its own (`hooks/useWindow`).
    return createElement(Root, {
      windowId: parseStringProp(initialProps.windowId),
      initialURL: parseStringProp(initialProps.initialURL),
      initialURLRestored: initialProps.initialURLRestored === true,
    });
  };
};

/** A window's root props, as the scene delegate passes them. */
interface WindowRootProps {
  windowId?: unknown;
  initialURL?: unknown;
  initialURLRestored?: unknown;
}

const parseStringProp = (value: unknown) =>
  typeof value === 'string' && value ? value : undefined;
