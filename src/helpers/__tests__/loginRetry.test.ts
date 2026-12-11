import { loginRetryDelay, retriesOnTimer } from 'helpers/loginRetry';

it('waits longer and longer, up to a limit, for each failure', () => {
  expect([0, 1, 2, 3, 9].map(n => loginRetryDelay(n, 'offline'))).toEqual([
    30_000, 60_000, 120_000, 300_000, 300_000,
  ]);
  expect([0, 1, 2, 3, 9].map(n => loginRetryDelay(n, 'serverError'))).toEqual([
    60_000, 300_000, 900_000, 1_800_000, 1_800_000,
  ]);
  const hour = 3_600_000;
  expect([0, 1, 2, 3, 9].map(n => loginRetryDelay(n, 'unrecognized'))).toEqual([
    hour / 2,
    hour,
    2 * hour,
    4 * hour,
    4 * hour,
  ]);
});

it('retries only a login that may go through the next time', () => {
  expect(retriesOnTimer('offline')).toBe(true);
  expect(retriesOnTimer('serverError')).toBe(true);
  expect(retriesOnTimer('unrecognized')).toBe(true);
  expect(retriesOnTimer('badCredential')).toBe(false);
  expect(retriesOnTimer('untrustedDevice')).toBe(false);
  expect(retriesOnTimer('failed')).toBe(false);
  expect(retriesOnTimer(null)).toBe(false);
});
