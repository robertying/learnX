/**
 * Waits for `promise`, but no longer than `ms`: resolves to its value, or to
 * undefined once `ms` has passed, and rejects if it rejects first. The work
 * itself isn't stopped; whatever it does after that is no longer waited for.
 */
export async function waitAtMost<T>(
  promise: Promise<T>,
  ms: number,
): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<undefined>(resolve => {
        timer = setTimeout(resolve, Math.max(0, ms));
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Waits for `promise` until `signal` aborts: resolves to its value, or to
 * undefined once `signal` aborts (at once if it already has), and rejects if
 * it rejects first. Without a signal it's the promise itself. The work isn't
 * stopped, as with `waitAtMost`.
 */
export async function waitUntilAborted<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T | undefined> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    return undefined;
  }
  let onAbort = () => {};
  try {
    return await Promise.race([
      promise,
      new Promise<undefined>(resolve => {
        onAbort = () => resolve(undefined);
        signal.addEventListener('abort', onAbort);
      }),
    ]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
