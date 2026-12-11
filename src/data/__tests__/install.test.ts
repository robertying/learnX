import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Storage from 'expo-sqlite/kv-store';
import DeviceInfo from 'constants/DeviceInfo';
import { useAppStateStore } from 'data/appState';
import { startNewInstall, INSTALLED_KEY } from 'data/install';
import { CREDENTIALS_KEY } from 'data/credentials';
import { LEGACY_IMPORTED_KEY, LEGACY_ROOT_KEY } from 'data/legacy';

const keychain: Map<string, string> = (SecureStore as any).__store;
const kv: Map<string, string> = (Storage as any).__store;

beforeEach(async () => {
  keychain.clear();
  kv.clear();
  await AsyncStorage.clear();
  useAppStateStore.setState({ changelogSeenVersion: null });
  keychain.set(CREDENTIALS_KEY, '{"username":"2020011234"}');
});

describe('startNewInstall', () => {
  it('drops a login the keychain kept from before a reinstall, and badges no changelog', async () => {
    await startNewInstall();
    expect(keychain.has(CREDENTIALS_KEY)).toBe(false);
    expect(kv.get(INSTALLED_KEY)).toBe('1');
    expect(useAppStateStore.getState().changelogSeenVersion).toBe(
      DeviceInfo.appVersion(),
    );
  });

  it('keeps the login and the changelog badge on later launches', async () => {
    kv.set(INSTALLED_KEY, '1');
    await startNewInstall();
    expect(keychain.has(CREDENTIALS_KEY)).toBe(true);
    expect(useAppStateStore.getState().changelogSeenVersion).toBeNull();
  });

  it('keeps the login and the changelog badge of an update from 18.0.x', async () => {
    await AsyncStorage.setItem(LEGACY_ROOT_KEY, '{}');
    await startNewInstall();
    expect(keychain.has(CREDENTIALS_KEY)).toBe(true);
    expect(useAppStateStore.getState().changelogSeenVersion).toBeNull();
    expect(kv.get(INSTALLED_KEY)).toBe('1');
  });

  it('keeps the login of a build that ran before this check', async () => {
    kv.set(LEGACY_IMPORTED_KEY, '1');
    await startNewInstall();
    expect(keychain.has(CREDENTIALS_KEY)).toBe(true);
  });
});
