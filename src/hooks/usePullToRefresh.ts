import { useState } from 'react';
import { getAuth, useLoggedIn, useLoggingIn } from 'data/auth';
import { isRefusal, PartialRefreshError } from 'helpers/errors';
import { getLoginFailedMessage } from 'helpers/loginFailureText';
import { login } from 'data/login';
import { toast } from 'components/Toast';
import { t } from 'helpers/i18n';

/** What a list's refetch resolves to: whether it failed, and how. */
export interface RefreshResult {
  isError: boolean;
  error?: unknown;
}

/**
 * The result that stands for several lists refreshed together: one that failed
 * outright, else one that some courses are missing from, else a success.
 */
export const getWorstResult = (
  results: readonly RefreshResult[],
): RefreshResult => {
  const failed = results.filter(result => result.isError);
  return (
    failed.find(result => !(result.error instanceof PartialRefreshError)) ??
    failed[0] ?? { isError: false }
  );
};

/**
 * Pull to refresh for a list: refetches while logged in, and says so when
 * that fails, also when only some courses do. With no session (offline, or a
 * failed login) it logs in again with the saved login instead; the lists refetch on their own once it
 * succeeds, and the status line above them reports a failure. A saved login
 * the server refused isn't tried again: the toast says why, and the status
 * line offers to log in.
 *
 * `refreshing` is true only for a refresh the user started, until it ends.
 * Fetches the app starts itself (at launch, on returning to the app, when
 * another screen mounts the same list) show no spinner: setting a
 * RefreshControl refreshing from code on iOS pulls the list down under the
 * large title, and if it ends while the list is off screen the list can stay
 * pulled down.
 */
const usePullToRefresh = (
  refresh: () => Promise<RefreshResult | void> | RefreshResult | void,
) => {
  const loggedIn = useLoggedIn();
  const loggingIn = useLoggingIn();
  const [refreshing, setRefreshing] = useState(false);
  const [pulled, setPulled] = useState(false);

  if (pulled && !loggingIn) {
    setPulled(false);
  }

  const onRefresh = async () => {
    if (loggedIn) {
      setRefreshing(true);
      // A promise chain rather than try/finally, which the React Compiler
      // can't compile: the hook would lose its memoization.
      await Promise.resolve()
        .then(refresh)
        .then(result => {
          if (!result?.isError) {
            return;
          }
          if (result.error instanceof PartialRefreshError) {
            toast(t('refreshPartial'), 'warning');
          } else {
            toast(t('refreshFailed'), 'error');
          }
        })
        .finally(() => setRefreshing(false));
    } else if (isRefusal(getAuth().failure)) {
      toast(getLoginFailedMessage(getAuth().failure), 'error');
    } else if (!getAuth().loggingIn) {
      setPulled(true);
      void login({});
    }
  };

  return { refreshing: refreshing || (pulled && loggingIn), onRefresh };
};

export default usePullToRefresh;
