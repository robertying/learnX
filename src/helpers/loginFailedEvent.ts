import { type ApiError, FailReason } from '@robertying/thu-learn-lib';
import { apiReason, isNetworkError } from 'helpers/errors';

/** Where in the login a failure happened, as far as its reason tells. */
type LoginStep = 'sso' | 'roaming' | 'homepage' | 'unknown';

const STEPS: Partial<Record<FailReason, LoginStep>> = {
  [FailReason.ERROR_SETTING_COOKIES]: 'sso',
  [FailReason.ERROR_FETCH_FROM_ID]: 'sso',
  [FailReason.UNEXPECTED_ID_RESPONSE]: 'sso',
  [FailReason.BAD_CREDENTIAL]: 'sso',
  [FailReason.DEVICE_NOT_TRUSTED]: 'sso',
  [FailReason.ERROR_ROAMING]: 'roaming',
  [FailReason.INVALID_RESPONSE]: 'homepage',
};

const REASON_NAMES = new Map<string, string>(
  Object.entries(FailReason).map(([name, reason]) => [reason, name]),
);

/** The HTTP status thu-learn-lib puts in a login error's `extra`, if any. */
const httpStatus = (err: unknown) => {
  const extra = (err as Partial<ApiError> | null)?.extra as
    | { code?: unknown; status?: unknown }
    | null
    | undefined;
  const status = extra?.status ?? extra?.code;
  return typeof status === 'number' ? String(status) : 'none';
};

/**
 * The `login_failed` Analytics event for a failed login: which `FailReason`
 * (by its name), the step it belongs to, and the HTTP status when the error
 * carries one, so a change on the school's servers shows as a rise in one of
 * them. Nothing of what the server answered and nothing of the account. Null
 * for what says nothing about the servers: no connection, or no login to
 * send.
 */
export const loginFailedEvent = (
  err: unknown,
): Record<'reason' | 'step' | 'http_status', string> | null => {
  const reason = apiReason(err);
  if (
    reason === FailReason.NO_CREDENTIAL ||
    (reason !== FailReason.REQUEST_TIMEOUT && isNetworkError(err))
  ) {
    return null;
  }
  return {
    reason: (reason && REASON_NAMES.get(reason)) ?? 'UNKNOWN',
    step: (reason && STEPS[reason]) ?? 'unknown',
    http_status: httpStatus(err),
  };
};
