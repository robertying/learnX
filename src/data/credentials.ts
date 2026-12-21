import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { getLoginRetryDelay } from 'helpers/loginRetry';

/**
 * The SSO server turned the saved login down: a wrong password (as after a
 * change on the website) or a device fingerprint it no longer trusts.
 */
export interface LoginRefusal {
  failure: 'badCredential' | 'untrustedDevice';
  /** When, in ms since the epoch. */
  at: number;
}

/**
 * The SSO server answered the saved login with a page the app doesn't
 * recognize (`unrecognized` in helpers/errors).
 */
export interface UnrecognizedAnswer {
  /** When it last did, in ms since the epoch. */
  at: number;
  /** How many logins in a row it has answered so. */
  count: number;
}

/** What a login needs to sign in again without the user. */
export interface Credentials {
  username: string;
  password: string;
  fingerPrint: string;
  fingerGenPrint: string;
  fingerGenPrint3: string;
  /**
   * Kept with the login, so no JS runtime (a background sync, the next
   * launch) tries it again by itself; gone once a login goes through or a new
   * one is saved.
   */
  refused?: LoginRefusal;
  /**
   * Kept with the login, so every JS runtime (a background sync, the next
   * launch) waits before sending the password by itself again; gone once a
   * login goes through or a new one is saved.
   */
  unrecognized?: UnrecognizedAnswer;
}

export const CREDENTIALS_KEY = 'credentials';

/**
 * Where redux-persist-expo-securestore kept the persisted `auth` slice up to
 * 18.0.3: `persist:auth` with characters outside [a-z0-9.\-_] replaced by `_`.
 */
export const LEGACY_AUTH_KEY = 'persist_auth';

const options: SecureStore.SecureStoreOptions = {
  // Lets the background refresh read them while the device is locked. Kept
  // out of backups and off other devices: a restored phone signs in again.
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

interface CredentialsState {
  credentials: Credentials | null;
}

/**
 * The saved login. Lives in the keychain (iOS) or Keystore-backed storage
 * (Android); this store mirrors it in memory once `loadCredentials` resolves.
 */
export const useCredentialsStore = create<CredentialsState>()(() => ({
  credentials: null,
}));

export const useCredentials = () =>
  useCredentialsStore(state => state.credentials);

export const getCredentials = () => useCredentialsStore.getState().credentials;

/** Whether `credentials` hold everything an automatic login needs. */
export const hasSavedLogin = (
  credentials: Credentials | null | undefined = getCredentials(),
) =>
  !!credentials?.username &&
  !!credentials.password &&
  !!credentials.fingerPrint;

const isCredentials = (value: unknown): value is Credentials => {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const c = value as Record<string, unknown>;
  return (
    typeof c.username === 'string' &&
    !!c.username &&
    typeof c.password === 'string' &&
    !!c.password &&
    typeof c.fingerPrint === 'string' &&
    typeof c.fingerGenPrint === 'string' &&
    typeof c.fingerGenPrint3 === 'string'
  );
};

const parse = (raw: string): Credentials | null => {
  try {
    const value: unknown = JSON.parse(raw);
    return isCredentials(value) ? value : null;
  } catch {
    return null;
  }
};

/**
 * redux-persist stored the slice as a JSON object whose values are themselves
 * JSON strings, e.g. `{"username":"\"2020011234\"","fingerGenPrint":"null"}`.
 */
export const parseLegacyAuth = (raw: string | null): Credentials | null => {
  if (!raw) {
    return null;
  }
  try {
    const outer: unknown = JSON.parse(raw);
    if (!outer || typeof outer !== 'object') {
      return null;
    }
    const readField = (key: string) => {
      const value = (outer as Record<string, unknown>)[key];
      if (typeof value !== 'string') {
        return '';
      }
      const inner: unknown = JSON.parse(value);
      return typeof inner === 'string' ? inner : '';
    };
    const credentials: Credentials = {
      username: readField('username'),
      password: readField('password'),
      fingerPrint: readField('fingerPrint'),
      fingerGenPrint: readField('fingerGenPrint'),
      fingerGenPrint3: readField('fingerGenPrint3'),
    };
    return isCredentials(credentials) ? credentials : null;
  } catch {
    return null;
  }
};

const read = async (): Promise<Credentials | null> => {
  const current = await SecureStore.getItemAsync(CREDENTIALS_KEY, options);
  if (current) {
    return parse(current);
  }

  // One-time move from the redux-persist key. The legacy key is removed only
  // once the new one is written, so a failed write retries on next launch.
  const legacy = await SecureStore.getItemAsync(LEGACY_AUTH_KEY);
  if (!legacy) {
    return null;
  }
  const credentials = parseLegacyAuth(legacy);
  if (credentials) {
    await SecureStore.setItemAsync(
      CREDENTIALS_KEY,
      JSON.stringify(credentials),
      options,
    );
  }
  await SecureStore.deleteItemAsync(LEGACY_AUTH_KEY);
  return credentials;
};

let loading: Promise<void> | null = null;
/** How often the login was forgotten (`forgetCredentials`). */
let forgets = 0;

/**
 * Reads the saved login into memory, then resolves to the current one. Safe to
 * call more than once: storage is read only until a read succeeds, and later
 * calls resolve to the login as it is now (after a logout or a login as
 * someone else), not as it was at that read. Resolves to null if nothing is
 * saved or the read fails. A failed read is tried again by the next call: the
 * keychain can refuse it for a while (a background task on a locked iPhone
 * reading the legacy key, a passing Keystore error), and the saved login must
 * not look logged out until the app is restarted.
 */
export const loadCredentials = async () => {
  if (!loading) {
    const forgetsBefore = forgets;
    loading = read().then(
      credentials => {
        // A login that finished while the read was in flight wins, and so
        // does a logout, or a new install dropping the login the keychain
        // kept (`data/install`): the read may be of what was just removed.
        if (!getCredentials() && forgets === forgetsBefore) {
          useCredentialsStore.setState({ credentials });
        }
      },
      () => {
        loading = null;
      },
    );
  }
  await loading;
  return getCredentials();
};

/** Saves a login to memory and the keychain. */
export const saveCredentials = async (credentials: Credentials) => {
  useCredentialsStore.setState({ credentials });
  await SecureStore.setItemAsync(
    CREDENTIALS_KEY,
    JSON.stringify(credentials),
    options,
  );
};

/**
 * Forgets the saved login in memory, so nothing logs in with it from now on;
 * `clearCredentials` removes it from the keychain too.
 */
export const forgetCredentials = () => {
  forgets += 1;
  useCredentialsStore.setState({ credentials: null });
};

export const clearCredentials = async () => {
  forgetCredentials();
  await Promise.all([
    SecureStore.deleteItemAsync(CREDENTIALS_KEY, options),
    // In case an earlier migration wrote the new key but failed to remove
    // this one; it must not bring the old login back after logging out.
    SecureStore.deleteItemAsync(LEGACY_AUTH_KEY),
  ]);
};

/**
 * How long after a refusal the saved login may be tried once more by itself
 * (in the foreground only, `data/source`): what was taken for a refusal may
 * have been a passing answer, such as a page shown during maintenance, and
 * one try a day can't lock the account.
 */
export const REFUSED_LOGIN_RETRY_MS = 24 * 60 * 60 * 1000;

/** Why the server turned the saved login down, if it did. */
export const getSavedLoginRefusal = () => getCredentials()?.refused;

/** Whether a refused saved login may be tried again by itself now. */
export const isRefusedLoginRetryDue = (now = Date.now()) => {
  const refused = getSavedLoginRefusal();
  return !!refused && now - refused.at >= REFUSED_LOGIN_RETRY_MS;
};

/** Remembers that the server turned the saved login down, from now. */
export const noteSavedLoginRefused = async (
  failure: LoginRefusal['failure'],
) => {
  const credentials = getCredentials();
  if (credentials) {
    await saveCredentials({
      ...credentials,
      refused: { failure, at: Date.now() },
    });
  }
};

/**
 * Whether a login nobody asked for (a background sync, a request that finds
 * the session expired) may send the saved login now: not until the wait for
 * its place in the row of unrecognized answers is over (helpers/loginRetry).
 * A login the app asks for, as when it opens or a list is refreshed, doesn't
 * wait.
 */
export const isUnrecognizedLoginRetryDue = (now = Date.now()) => {
  const unrecognized = getCredentials()?.unrecognized;
  return (
    !unrecognized ||
    now - unrecognized.at >=
      getLoginRetryDelay(unrecognized.count - 1, 'unrecognized')
  );
};

/** Remembers one more unrecognized answer to the saved login, from now. */
export const noteSavedLoginUnrecognized = async () => {
  const credentials = getCredentials();
  if (credentials) {
    await saveCredentials({
      ...credentials,
      unrecognized: {
        at: Date.now(),
        count: (credentials.unrecognized?.count ?? 0) + 1,
      },
    });
  }
};

/**
 * Forgets what the server last made of the saved login (a refusal, an
 * unrecognized answer), once a login went through.
 */
export const noteSavedLoginAccepted = async () => {
  const credentials = getCredentials();
  if (credentials?.refused || credentials?.unrecognized) {
    const rest = { ...credentials };
    delete rest.refused;
    delete rest.unrecognized;
    await saveCredentials(rest);
  }
};
