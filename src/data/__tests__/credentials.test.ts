import * as SecureStore from 'expo-secure-store';

type Module = typeof import('data/credentials');

const keychain: Map<string, string> = (SecureStore as any).__store;

const credentials = {
  username: '2020011234',
  password: 'secret',
  fingerPrint: 'fp',
  fingerGenPrint: 'fgp',
  fingerGenPrint3: 'fgp3',
};

/** What redux-persist-expo-securestore wrote for the auth slice. */
const legacyAuth = (auth: Record<string, string | null>) =>
  JSON.stringify({
    ...Object.fromEntries(
      Object.entries(auth).map(([key, value]) => [key, JSON.stringify(value)]),
    ),
    _persist: JSON.stringify({ version: -1, rehydrated: true }),
  });

// A fresh module per test: loadCredentials reads storage only once.
let m: Module;
beforeEach(() => {
  keychain.clear();
  jest.isolateModules(() => {
    m = require('data/credentials');
  });
});

describe('loadCredentials', () => {
  it('resolves to null when nothing is saved', async () => {
    await expect(m.loadCredentials()).resolves.toBeNull();
    expect(m.getCredentials()).toBeNull();
  });

  it('reads saved credentials', async () => {
    keychain.set(m.CREDENTIALS_KEY, JSON.stringify(credentials));
    await expect(m.loadCredentials()).resolves.toEqual(credentials);
    expect(m.getCredentials()).toEqual(credentials);
  });

  it('reads storage once however often it is called', async () => {
    await Promise.all([m.loadCredentials(), m.loadCredentials()]);
    await m.loadCredentials();
    expect(SecureStore.getItemAsync).toHaveBeenCalledTimes(2); // new + legacy
  });

  it('reads storage again after a failed read', async () => {
    keychain.set(m.LEGACY_AUTH_KEY, legacyAuth(credentials));
    // The legacy key can't be read while the iPhone is locked.
    jest
      .mocked(SecureStore.getItemAsync)
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('errSecInteractionNotAllowed'));
    await expect(m.loadCredentials()).resolves.toBeNull();
    expect(keychain.has(m.LEGACY_AUTH_KEY)).toBe(true);

    await expect(m.loadCredentials()).resolves.toEqual(credentials);
    expect(m.getCredentials()).toEqual(credentials);
    expect(keychain.has(m.LEGACY_AUTH_KEY)).toBe(false);
    // Read once more after that success, and not again.
    await m.loadCredentials();
    expect(SecureStore.getItemAsync).toHaveBeenCalledTimes(4);
  });

  it('shares a read in flight, even one that fails', async () => {
    jest
      .mocked(SecureStore.getItemAsync)
      .mockRejectedValueOnce(new Error('keystore'));
    const [a, b] = await Promise.all([
      m.loadCredentials(),
      m.loadCredentials(),
    ]);
    expect([a, b]).toEqual([null, null]);
    expect(SecureStore.getItemAsync).toHaveBeenCalledTimes(1);
  });

  it('keeps a login that finished while a read failed', async () => {
    jest
      .mocked(SecureStore.getItemAsync)
      .mockRejectedValueOnce(new Error('keystore'));
    const loading = m.loadCredentials();
    await m.saveCredentials(credentials);
    await expect(loading).resolves.toEqual(credentials);
  });

  it('moves a logged-in 18.0.3 install to the new key', async () => {
    keychain.set(m.LEGACY_AUTH_KEY, legacyAuth(credentials));
    await expect(m.loadCredentials()).resolves.toEqual(credentials);
    expect(JSON.parse(keychain.get(m.CREDENTIALS_KEY)!)).toEqual(credentials);
    expect(keychain.has(m.LEGACY_AUTH_KEY)).toBe(false);
  });

  it('keeps a legacy login that has no fingerprints yet', async () => {
    keychain.set(
      m.LEGACY_AUTH_KEY,
      legacyAuth({
        username: 'u',
        password: 'p',
        fingerPrint: null,
        fingerGenPrint: null,
        fingerGenPrint3: null,
      }),
    );
    await expect(m.loadCredentials()).resolves.toEqual({
      username: 'u',
      password: 'p',
      fingerPrint: '',
      fingerGenPrint: '',
      fingerGenPrint3: '',
    });
  });

  it('drops a legacy entry without a login', async () => {
    keychain.set(
      m.LEGACY_AUTH_KEY,
      legacyAuth({ username: null, password: null, fingerPrint: null }),
    );
    await expect(m.loadCredentials()).resolves.toBeNull();
    expect(keychain.size).toBe(0);
  });

  it('keeps the legacy entry when the new key cannot be written', async () => {
    keychain.set(m.LEGACY_AUTH_KEY, legacyAuth(credentials));
    jest
      .mocked(SecureStore.setItemAsync)
      .mockRejectedValueOnce(new Error('keychain unavailable'));
    await expect(m.loadCredentials()).resolves.toBeNull();
    expect(keychain.has(m.LEGACY_AUTH_KEY)).toBe(true);
  });

  it('prefers the new key over a leftover legacy entry', async () => {
    const newer = { ...credentials, password: 'newer' };
    keychain.set(m.CREDENTIALS_KEY, JSON.stringify(newer));
    keychain.set(m.LEGACY_AUTH_KEY, legacyAuth(credentials));
    await expect(m.loadCredentials()).resolves.toEqual(newer);
  });

  it('ignores a corrupt entry', async () => {
    keychain.set(m.CREDENTIALS_KEY, '{not json');
    await expect(m.loadCredentials()).resolves.toBeNull();
  });

  it('does not overwrite a login that finished during the read', async () => {
    keychain.set(m.CREDENTIALS_KEY, JSON.stringify(credentials));
    const loading = m.loadCredentials();
    const fresh = { ...credentials, username: 'fresh' };
    await m.saveCredentials(fresh);
    await expect(loading).resolves.toEqual(fresh);
  });

  it('does not bring back a login that was cleared during the read', async () => {
    // A new install drops the login the keychain kept while the launch's
    // first read of it is still in flight.
    keychain.set(m.CREDENTIALS_KEY, JSON.stringify(credentials));
    const loading = m.loadCredentials();
    await m.clearCredentials();
    await expect(loading).resolves.toBeNull();
    await expect(m.loadCredentials()).resolves.toBeNull();
  });

  it('resolves to the login as it is now on later calls', async () => {
    await expect(m.loadCredentials()).resolves.toBeNull();
    // Logged in after the first read, as on a fresh install.
    await m.saveCredentials(credentials);
    await expect(m.loadCredentials()).resolves.toEqual(credentials);
    // Logged out, then in as someone else.
    await m.clearCredentials();
    await expect(m.loadCredentials()).resolves.toBeNull();
    const other = { ...credentials, username: 'other' };
    await m.saveCredentials(other);
    await expect(m.loadCredentials()).resolves.toEqual(other);
  });
});

describe('saveCredentials', () => {
  it('saves to the keychain and memory', async () => {
    await m.saveCredentials(credentials);
    expect(m.getCredentials()).toEqual(credentials);
    expect(JSON.parse(keychain.get(m.CREDENTIALS_KEY)!)).toEqual(credentials);
  });

  it('notifies subscribers', async () => {
    const listener = jest.fn();
    const unsubscribe = m.useCredentialsStore.subscribe(listener);
    await m.saveCredentials(credentials);
    expect(listener).toHaveBeenCalledWith(
      { credentials },
      { credentials: null },
    );
    unsubscribe();
  });
});

describe('an unrecognized answer to the saved login', () => {
  const HOUR = 60 * 60 * 1000;

  it('is counted with the login, in the keychain, until a login goes through', async () => {
    jest.useFakeTimers({ now: 1_000 });
    await m.saveCredentials(credentials);
    await m.noteSavedLoginUnrecognized();
    jest.setSystemTime(2_000);
    await m.noteSavedLoginUnrecognized();
    const unrecognized = { at: 2_000, count: 2 };
    expect(JSON.parse(keychain.get(m.CREDENTIALS_KEY)!)).toEqual({
      ...credentials,
      unrecognized,
    });

    await m.noteSavedLoginAccepted();
    expect(m.getCredentials()).toEqual(credentials);
    expect(JSON.parse(keychain.get(m.CREDENTIALS_KEY)!)).toEqual(credentials);
  });

  it('makes a login nobody asked for wait 30 minutes, 1, 2, then 4 hours', async () => {
    jest.useFakeTimers({ now: 0 });
    await m.saveCredentials(credentials);
    expect(m.isUnrecognizedLoginRetryDue()).toBe(true);
    let now = 0;
    for (const wait of [HOUR / 2, HOUR, 2 * HOUR, 4 * HOUR, 4 * HOUR]) {
      await m.noteSavedLoginUnrecognized();
      jest.setSystemTime(now + wait - 1);
      expect(m.isUnrecognizedLoginRetryDue()).toBe(false);
      now += wait;
      jest.setSystemTime(now);
      expect(m.isUnrecognizedLoginRetryDue()).toBe(true);
    }
  });

  it('is gone with a new login saved, and needs a saved login', async () => {
    await m.noteSavedLoginUnrecognized();
    expect(m.getCredentials()).toBeNull();
    await m.saveCredentials(credentials);
    await m.noteSavedLoginUnrecognized();
    await m.saveCredentials({ ...credentials, password: 'new' });
    expect(m.isUnrecognizedLoginRetryDue()).toBe(true);
  });
});

describe('a refused saved login', () => {
  it('is kept with the login, in the keychain, until a login goes through', async () => {
    jest.useFakeTimers({ now: 1_000 });
    await m.saveCredentials(credentials);
    await m.noteSavedLoginAccepted();
    expect(m.getSavedLoginRefusal()).toBeUndefined();

    await m.noteSavedLoginRefused('untrustedDevice');
    const refused = { failure: 'untrustedDevice', at: 1_000 };
    expect(m.getSavedLoginRefusal()).toEqual(refused);
    expect(JSON.parse(keychain.get(m.CREDENTIALS_KEY)!)).toEqual({
      ...credentials,
      refused,
    });

    await m.noteSavedLoginAccepted();
    expect(m.getCredentials()).toEqual(credentials);
    expect(JSON.parse(keychain.get(m.CREDENTIALS_KEY)!)).toEqual(credentials);
  });

  it('may be tried again by itself a day after it was refused', async () => {
    jest.useFakeTimers({ now: 1_000 });
    await m.saveCredentials(credentials);
    expect(m.isRefusedLoginRetryDue()).toBe(false);
    await m.noteSavedLoginRefused('badCredential');
    expect(m.isRefusedLoginRetryDue()).toBe(false);
    jest.setSystemTime(1_000 + m.REFUSED_LOGIN_RETRY_MS - 1);
    expect(m.isRefusedLoginRetryDue()).toBe(false);
    jest.setSystemTime(1_000 + m.REFUSED_LOGIN_RETRY_MS);
    expect(m.isRefusedLoginRetryDue()).toBe(true);
  });

  it('is gone with a new login saved, and needs a saved login', async () => {
    await m.noteSavedLoginRefused('badCredential');
    expect(m.getCredentials()).toBeNull();
    await m.saveCredentials(credentials);
    await m.noteSavedLoginRefused('badCredential');
    await m.saveCredentials({ ...credentials, password: 'new' });
    expect(m.getSavedLoginRefusal()).toBeUndefined();
  });

  it('is read back from the keychain', async () => {
    const refused = { failure: 'badCredential', at: 5 };
    keychain.set(
      m.CREDENTIALS_KEY,
      JSON.stringify({ ...credentials, refused }),
    );
    await m.loadCredentials();
    expect(m.getSavedLoginRefusal()).toEqual(refused);
  });
});

describe('clearCredentials', () => {
  it('removes the new and the legacy key', async () => {
    await m.saveCredentials(credentials);
    keychain.set(m.LEGACY_AUTH_KEY, legacyAuth(credentials));
    await m.clearCredentials();
    expect(m.getCredentials()).toBeNull();
    expect(keychain.size).toBe(0);
  });
});

describe('parseLegacyAuth', () => {
  it('reads nothing from an empty, corrupt or non-object entry', () => {
    expect(m.parseLegacyAuth(null)).toBeNull();
    expect(m.parseLegacyAuth('')).toBeNull();
    expect(m.parseLegacyAuth('{not json')).toBeNull();
    expect(m.parseLegacyAuth('null')).toBeNull();
    expect(m.parseLegacyAuth('"text"')).toBeNull();
  });

  it('counts a field that is missing or not a string as empty', () => {
    const raw = JSON.stringify({
      username: JSON.stringify('u'),
      password: JSON.stringify('p'),
      fingerPrint: 42,
      fingerGenPrint: JSON.stringify(null),
    });
    expect(m.parseLegacyAuth(raw)).toEqual({
      username: 'u',
      password: 'p',
      fingerPrint: '',
      fingerGenPrint: '',
      fingerGenPrint3: '',
    });
  });

  it('ignores a saved entry that is not a login', async () => {
    keychain.set(m.CREDENTIALS_KEY, JSON.stringify('just text'));
    await expect(m.loadCredentials()).resolves.toBeNull();
  });

  it.each(['username', 'password'])(
    'ignores a saved entry with an empty %s',
    async key => {
      keychain.set(
        m.CREDENTIALS_KEY,
        JSON.stringify({ ...credentials, [key]: '' }),
      );
      await expect(m.loadCredentials()).resolves.toBeNull();
    },
  );
});

// An automatic login with a part missing would be sent, and turned down, as a
// wrong password.
describe('hasSavedLogin', () => {
  it('takes a login with a username, a password and a fingerprint', () => {
    expect(m.hasSavedLogin(credentials)).toBe(true);
  });

  it.each(['username', 'password', 'fingerPrint'])(
    'takes none without the %s',
    key => {
      expect(m.hasSavedLogin({ ...credentials, [key]: '' })).toBe(false);
    },
  );
});
