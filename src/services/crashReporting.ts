import type { NavigationState, PartialState } from '@react-navigation/native';
import * as Updates from 'expo-updates';
import Crashlytics, { type StackFrame } from 'modules/crashlytics';
import { getCredentials, loadCredentials } from 'data/credentials';
import { type LoginSource, watchLoginFailures } from 'data/loginFailures';
import { watchLargestResponse } from 'data/responseSize';
import { buildLoginFailedEvent } from 'helpers/loginFailedEvent';
import { isMockUser } from 'helpers/mock';

// `at fn (file:line:column)`, `at fn (address at file:line:column)` (Hermes)
// or `at file:line:column`. Native frames (`at fn (native)`) have no location
// and are left out.
const FRAME_PATTERN =
  /^\s*at (?:(.+?) \()?(?:address at )?(.+?):(\d+):(\d+)\)?$/;

/** The frames of a Hermes or V8 `error.stack`, file names without their path or query. */
export const parseStack = (stack?: string): StackFrame[] =>
  (stack ?? '').split('\n').flatMap(line => {
    const match = FRAME_PATTERN.exec(line);
    if (!match) {
      return [];
    }
    const [, symbol, location, frameLine, column] = match;
    // Metro URLs carry their options after `?` or `//&`.
    const path = location.replace(/(\?|\/\/&).*$/, '');
    const file = path.split('/').pop() || path;
    return [
      {
        symbol: symbol || '<anonymous>',
        file,
        line: Number(frameLine),
        column: Number(column),
      },
    ];
  });

/**
 * Leaves the query and fragment out of every URL in `text`: they can carry
 * the CSRF token or ids that say whose data it is.
 */
export const scrubUrls = (text: string) =>
  text.replace(/(\bhttps?:\/\/[^\s?#"'<>]*)[?#][^\s"'<>]*/gi, '$1');

/**
 * Turns anything thrown into an `Error` that is safe to send: thu-learn-lib
 * rejects with plain `{ reason, extra }` objects whose `extra` can hold server
 * answers with the user's data, so only the `reason` goes; for other objects,
 * only their keys.
 */
const toError = (value: unknown): Error => {
  if (value instanceof Error) {
    return value;
  }
  let message: string;
  let name = 'NonError';
  if (typeof value === 'string') {
    message = value;
  } else if (
    value &&
    typeof value === 'object' &&
    typeof (value as { reason?: unknown }).reason === 'string'
  ) {
    name = 'ApiError';
    message = (value as { reason: string }).reason;
  } else if (value && typeof value === 'object') {
    message = `{${Object.keys(value).join(', ')}}`;
  } else {
    message = String(value);
  }
  const error = new Error(message);
  error.name = name;
  return error;
};

// Debug builds and the mock account would only add noise.
const shouldReport = () =>
  !__DEV__ && !!Crashlytics && !isMockUser(getCredentials()?.username);

/**
 * Sends a non-fatal report to Crashlytics with the error's JS frames, after
 * `logs` (e.g. a React component stack). Never throws.
 */
export function recordError(error: unknown, ...logs: string[]) {
  if (!shouldReport()) {
    return;
  }
  try {
    const { name, message, stack } = toError(error);
    for (const log of logs) {
      Crashlytics!.log(scrubUrls(log));
    }
    Crashlytics!.recordError(
      name || 'Error',
      scrubUrls(message),
      parseStack(stack),
    );
  } catch {
    // Reporting must never be the reason the app fails.
  }
}

/** Sent with every later report. Never throws. */
export function setCustomKey(key: string, value: string) {
  if (!shouldReport()) {
    return;
  }
  try {
    Crashlytics!.setCustomKey(key, value);
  } catch {}
}

/**
 * Sends a Firebase Analytics event, for what's worth counting but isn't an
 * error. Its parameters show in reports once registered as custom dimensions
 * (strings) or metrics (numbers) in the Firebase console. Never throws.
 */
export function logEvent(
  name: string,
  parameters: Record<string, string | number>,
) {
  if (!shouldReport()) {
    return;
  }
  try {
    Crashlytics!.logEvent(name, parameters);
  } catch {}
}

/**
 * Which JS bundle is running: its update id, which names its source map, and
 * whether it is an over-the-air update or the one built into the app.
 */
export const getJsBundle = ({
  updateId,
  isEmbeddedLaunch,
}: Pick<typeof Updates, 'updateId' | 'isEmbeddedLaunch'>) => ({
  update_id: updateId ?? 'embedded',
  bundle: isEmbeddedLaunch ? 'embedded' : 'update',
});

/**
 * Sends a `js_bundle` Analytics event for this JS launch, so Analytics counts
 * the users on each bundle once `update_id` and `bundle` are registered as
 * custom dimensions. A launch into a new update, also a reload into it, sends
 * another. Waits for the saved login, so the mock account is left out.
 */
export async function logJsBundle() {
  await loadCredentials();
  logEvent('js_bundle', getJsBundle(Updates));
}

/**
 * Sends a `login_failed` Analytics event for a login the server answered and
 * didn't let through (`buildLoginFailedEvent`), so a change on the school's servers
 * is seen when it starts. `login` tells a `new` login, just made on the SSO
 * page, from the `saved` one: a new login that isn't trusted was never saved as
 * a trusted browser, a saved one lost its place there. A failure with no
 * thu-learn-lib reason (`UNKNOWN`) came from something else on the way, which
 * the event can't tell: it is also reported to Crashlytics, with its message
 * and stack. Not for `username`'s login when that is the mock account, which
 * fails on purpose.
 */
export function logLoginFailed(
  error: unknown,
  username: string | null | undefined,
  source: LoginSource,
) {
  const event = buildLoginFailedEvent(error);
  if (!event || isMockUser(username)) {
    return;
  }
  logEvent('login_failed', { ...event, login: source });
  if (event.reason === 'UNKNOWN') {
    recordError(error, 'Login failed with no thu-learn-lib reason');
  }
}

/** Counts failed logins in Analytics from now on (`logLoginFailed`). */
export const countLoginFailures = () => watchLoginFailures(logLoginFailed);

/**
 * Keeps the size in KB of this launch's largest Web Learning response in the
 * `largest_response_kb` key, so a crash for memory says whether it followed a
 * large one.
 */
export const reportLargestResponse = () =>
  watchLargestResponse(sizeKB =>
    setCustomKey('largest_response_kb', String(sizeKB)),
  );

let installed = false;

/**
 * Reports every uncaught JS error before React Native's own handler, which
 * still turns fatal ones into a native crash. The report is written first, so
 * Crashlytics sends it with the crash; `js_fatal` matches the two up.
 */
export function installGlobalErrorHandler() {
  if (installed) {
    return;
  }
  installed = true;

  const defaultHandler = ErrorUtils.getGlobalHandler();
  setCustomKey('js_fatal', 'false');
  // Which JS bundle is running, whose source map decodes the report's frames.
  setCustomKey('js_bundle', getJsBundle(Updates).update_id);
  ErrorUtils.setGlobalHandler((error, isFatal) => {
    if (isFatal) {
      setCustomKey('js_fatal', 'true');
    }
    recordError(error);
    defaultHandler(error, isFatal);
  });
}

// Each launch reports at most this many unhandled rejections, and each
// distinct one once, so a failing loop can't flood Crashlytics.
const MAX_REJECTION_REPORTS = 10;

let trackingRejections = false;

/**
 * Reports promise rejections nothing handled as non-fatal errors. Hermes only
 * tracks them in development, where React Native shows them in LogBox, so this
 * turns its tracker on in release builds.
 */
export function installRejectionTracker() {
  const hermes = (globalThis as any).HermesInternal;
  if (__DEV__ || trackingRejections || !hermes?.enablePromiseRejectionTracker) {
    return;
  }
  trackingRejections = true;

  const reported = new Set<string>();
  hermes.enablePromiseRejectionTracker({
    allRejections: true,
    onUnhandled: (_id: number, rejection: unknown) => {
      const error = toError(rejection);
      const key = `${error.name}: ${error.message}`;
      if (reported.size >= MAX_REJECTION_REPORTS || reported.has(key)) {
        return;
      }
      reported.add(key);
      recordError(error, 'Unhandled promise rejection');
    },
    onHandled: () => {},
  });
}

type State = NavigationState | PartialState<NavigationState>;

const getCurrentRouteName = (state: State | undefined): string | undefined => {
  let route: State['routes'][number] | undefined;
  while (state) {
    route = state.routes[state.index ?? state.routes.length - 1];
    state = route?.state as State | undefined;
  }
  return route?.name;
};

/**
 * Keeps the `screen` key on the screen last navigated to, in any navigation
 * container. For their `onStateChange`.
 */
export function trackScreen(state: NavigationState | undefined) {
  const name = getCurrentRouteName(state);
  if (name) {
    setCustomKey('screen', name);
  }
}
