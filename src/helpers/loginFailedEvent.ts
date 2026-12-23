import {
  type ApiError,
  FailReason,
  ROAMING_ENTRY_URL,
} from '@robertying/thu-learn-lib';
import Urls from 'constants/Urls';
import { getApiReason, isNetworkError } from 'helpers/errors';

/** Where in the login a failure happened, as far as the error tells. */
type LoginStep = 'sso' | 'roaming' | 'homepage' | 'session' | 'unknown';

const STEPS: Partial<Record<FailReason, LoginStep>> = {
  [FailReason.ERROR_SETTING_COOKIES]: 'sso',
  [FailReason.ERROR_FETCH_FROM_ID]: 'sso',
  [FailReason.UNEXPECTED_ID_RESPONSE]: 'sso',
  [FailReason.BAD_CREDENTIAL]: 'sso',
  [FailReason.DEVICE_NOT_TRUSTED]: 'sso',
  [FailReason.ERROR_ROAMING]: 'roaming',
  [FailReason.INVALID_RESPONSE]: 'homepage',
};

/**
 * The step of the login that asked `url`: id.tsinghua's SSO, the roaming
 * entry that trades the ticket for a Web Learning session, the homepage the
 * CSRF token is read from, or, before any login, the check whether the last
 * session still works, the only one to ask Web Learning's API (`/b/`).
 * thu-learn-lib leaves the query out.
 */
const getStepOfUrl = (url: string): LoginStep => {
  if (url.startsWith(`${Urls.id}/`)) {
    return 'sso';
  }
  if (url.startsWith(ROAMING_ENTRY_URL)) {
    return 'roaming';
  }
  if (url.startsWith(`${Urls.learn}/f/wlxt/index/course/`)) {
    return 'homepage';
  }
  if (url.startsWith(`${Urls.learn}/b/`)) {
    return 'session';
  }
  return 'unknown';
};

/**
 * Where in the login `err` happened: by its reason, or for a request that got
 * no answer in time, by the address thu-learn-lib puts in its `extra`.
 */
const getStep = (err: unknown, reason: FailReason | undefined): LoginStep => {
  if (reason === FailReason.REQUEST_TIMEOUT) {
    const url = ((err as Partial<ApiError>).extra as { url?: unknown } | null)
      ?.url;
    return typeof url === 'string' ? getStepOfUrl(url) : 'unknown';
  }
  return (reason && STEPS[reason]) ?? 'unknown';
};

const REASON_NAMES = new Map<string, string>(
  Object.entries(FailReason).map(([name, reason]) => [reason, name]),
);

/** The longest value Analytics takes for an event's parameter. */
const MAX_VALUE_LENGTH = 100;

/** The HTTP status thu-learn-lib puts in a login error's `extra`, if any. */
const getHttpStatus = (err: unknown) => {
  const extra = (err as Partial<ApiError> | null)?.extra as
    | { code?: unknown; status?: unknown }
    | null
    | undefined;
  const status = extra?.status ?? extra?.code;
  return typeof status === 'number' ? String(status) : 'none';
};

/** What the event tells of a page the login doesn't recognize. */
type PageFacts = Record<'page_type' | 'page_length' | 'page_readable', string>;

/**
 * The type, length and readability of the page behind
 * `UNEXPECTED_ID_RESPONSE`, which tell one page from another without its
 * text. A page isn't readable when it has bytes its encoding doesn't allow,
 * decoded as U+FFFD.
 */
const getPageFacts = (err: unknown): PageFacts | null => {
  const extra = (err as Partial<ApiError>).extra as
    | { contentType?: unknown; length?: unknown; text?: unknown }
    | null
    | undefined;
  if (typeof extra?.length !== 'number' || typeof extra.text !== 'string') {
    return null;
  }
  return {
    page_type:
      typeof extra.contentType === 'string'
        ? extra.contentType.toLowerCase().slice(0, MAX_VALUE_LENGTH)
        : 'none',
    page_length: String(extra.length),
    page_readable: extra.text.includes('\uFFFD') ? 'no' : 'yes',
  };
};

/**
 * The `login_failed` Analytics event for a failed login: which `FailReason`
 * (by its name), the step it belongs to, and the HTTP status when the error
 * carries one, so a change on the school's servers shows as a rise in one of
 * them, and for a page the login doesn't recognize, its `PageFacts`. Nothing of what the server answered and nothing of the account. Null
 * for what says nothing about the servers: no connection, or no login to
 * send.
 */
export const buildLoginFailedEvent = (
  err: unknown,
):
  | (Record<'reason' | 'step' | 'http_status', string> & Partial<PageFacts>)
  | null => {
  const reason = getApiReason(err);
  if (
    reason === FailReason.NO_CREDENTIAL ||
    (reason !== FailReason.REQUEST_TIMEOUT && isNetworkError(err))
  ) {
    return null;
  }
  return {
    reason: (reason && REASON_NAMES.get(reason)) ?? 'UNKNOWN',
    step: getStep(err, reason),
    http_status: getHttpStatus(err),
    ...(reason === FailReason.UNEXPECTED_ID_RESPONSE && getPageFacts(err)),
  };
};
