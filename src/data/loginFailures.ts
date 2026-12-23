/**
 * What a login rejects with (as an ApiError's `extra`) when it gives an
 * answer remembered from an earlier login instead of asking the server
 * (`data/source`), so it isn't taken for a new answer.
 */
export const REMEMBERED = 'remembered answer';

/** Whether a login was just typed and captured by SSO, or the saved one. */
export type LoginSource = 'new' | 'saved';

type Listener = (
  error: unknown,
  username: string | null | undefined,
  source: LoginSource,
) => void;

let listener: Listener | undefined;

/**
 * Has `onFailure` told of every failed login the server was asked about,
 * with the account it was for and whether that login was new. Reporting lives
 * in `services/crashReporting`, which the data layer doesn't import.
 */
export const watchLoginFailures = (onFailure: Listener) => {
  listener = onFailure;
};

/**
 * Tells the watcher of a failed login, unless it only repeats a remembered
 * answer, which was told when the server gave it.
 */
export const noteLoginFailure = (
  error: unknown,
  username: string | null | undefined,
  source: LoginSource,
) => {
  if ((error as { extra?: unknown } | null)?.extra !== REMEMBERED) {
    listener?.(error, username, source);
  }
};
