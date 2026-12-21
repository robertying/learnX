import type { LoginFailure } from 'helpers/errors';

/** The login failures retried on a timer. */
export type RetriedFailure = 'offline' | 'serverError' | 'unrecognized';

/**
 * Seconds between quiet login retries, by why the login failed. Offline: 30 s,
 * 1 m, 2 m, then 5 m, so a connection that comes back is noticed soon. Server
 * errors: 1 m, 5 m, 15 m, then 30 m, since an outage tends to last and every
 * try is a few requests to a server that's struggling. An answer the login
 * doesn't recognize: 30 m, 1 h, 2 h, then 4 h. It may pass, but every try
 * sends the password to a server that may be turning it down in a way the app
 * can't read, so the tries stay far apart. Refused logins (`isRefusal` in
 * helpers/errors) aren't retried on a timer: the app tries a refused saved
 * login again only a day later (`isRefusedLoginRetryDue` in data/credentials).
 */
const RETRY_DELAYS: Record<RetriedFailure, readonly number[]> = {
  offline: [30, 60, 120, 300],
  serverError: [60, 300, 900, 1800],
  unrecognized: [1800, 3600, 7200, 14400],
};

/** Whether a failed login is retried on a timer. */
export const retriesOnTimer = (
  failure: LoginFailure | null,
): failure is RetriedFailure =>
  failure === 'offline' ||
  failure === 'serverError' ||
  failure === 'unrecognized';

/**
 * How long to wait before the given retry (counted from 0) after a failure
 * that `retriesOnTimer`.
 */
export const getLoginRetryDelay = (
  attempt: number,
  failure: RetriedFailure,
) => {
  const delays = RETRY_DELAYS[failure];
  return delays[Math.min(attempt, delays.length - 1)] * 1000;
};
