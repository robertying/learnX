import { useEffect, useEffectEvent, useState } from 'react';
import { getAuth, useLoggedIn, useLoggingIn } from 'data/auth';
import { isRefusal } from 'helpers/errors';
import { getLoginFailedMessage } from 'helpers/loginFailureText';
import { login } from 'data/login';
import { toast } from 'components/Toast';
import { t } from 'helpers/i18n';

/** What a list's refetch resolves to; only whether it failed matters. */
type RefreshResult = { isError: boolean } | void;

/** A pull made without a session, until the refresh after the login ends. */
interface Wait {
  /** What `onRefresh` returned; it never rejects. */
  ended: Promise<void>;
  end: () => void;
}

const createWait = (): Wait => {
  let end = () => {};
  const ended = new Promise<void>(resolve => {
    end = resolve;
  });
  return { ended, end };
};

/**
 * Pull to refresh for a list: refetches while logged in, and says so when
 * that fails. With no session it waits for the login first, the one under way
 * (at launch) or else a new one with the saved login, and refetches once it
 * succeeds; the status line above the lists reports a failed one. A saved
 * login the server refused isn't tried again: the toast says why, and the
 * status line offers to log in.
 *
 * `refreshing` is true only for a refresh the user started, until it ends,
 * which is also when `onRefresh`'s promise settles (a Form's indicator shows
 * until then).
 * Fetches the app starts itself (at launch, on returning to the app, when
 * another screen mounts the same list) show no spinner: setting a
 * RefreshControl refreshing from code on iOS pulls the list down under the
 * large title, and if it ends while the list is off screen the list can stay
 * pulled down.
 */
const usePullToRefresh = (
  refresh: () => Promise<RefreshResult> | RefreshResult,
) => {
  const loggedIn = useLoggedIn();
  const loggingIn = useLoggingIn();
  const [refreshing, setRefreshing] = useState(false);
  const [wait, setWait] = useState<Wait | null>(null);

  // A promise chain rather than try/finally, which the React Compiler can't
  // compile: the hook would lose its memoization.
  const runRefresh = () =>
    Promise.resolve()
      .then(refresh)
      .then(result => {
        if (result?.isError) {
          toast(t('refreshFailed'), 'error');
        }
      });

  // From the render after the login, whose `refresh` sees the session.
  const finishWait = useEffectEvent(({ end }: Wait) =>
    (loggedIn ? runRefresh() : Promise.resolve()).finally(() => {
      setWait(null);
      end();
    }),
  );
  useEffect(() => {
    if (wait && !loggingIn) {
      void finishWait(wait);
    }
  }, [wait, loggingIn]);

  const waitForLogin = () => {
    const current = wait ?? createWait();
    setWait(current);
    return current.ended;
  };

  const onRefresh = async () => {
    if (loggedIn) {
      setRefreshing(true);
      await runRefresh().finally(() => setRefreshing(false));
    } else if (getAuth().loggingIn) {
      await waitForLogin();
    } else if (isRefusal(getAuth().failure)) {
      toast(getLoginFailedMessage(getAuth().failure), 'error');
    } else {
      void login({});
      await waitForLogin();
    }
  };

  return { refreshing: refreshing || !!wait, onRefresh };
};

export default usePullToRefresh;
