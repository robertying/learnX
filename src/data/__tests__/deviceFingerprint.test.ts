import * as SecureStore from 'expo-secure-store';
import {
  clearCredentials,
  type Credentials,
  saveCredentials,
} from 'data/credentials';
import {
  DEVICE_FINGERPRINT_KEY,
  loadDeviceFingerprint,
} from 'data/deviceFingerprint';
import { MOCK_FINGER_PRINT } from 'helpers/mock';

const saved: Credentials = {
  username: 'student',
  password: 'secret',
  fingerPrint: 'saved-fp',
  fingerGenPrint: '',
  fingerGenPrint3: '',
};

beforeEach(async () => {
  await clearCredentials();
  await SecureStore.deleteItemAsync(DEVICE_FINGERPRINT_KEY);
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('makes one fingerprint and keeps it', async () => {
  const fingerprint = await loadDeviceFingerprint();
  expect(fingerprint).toMatch(/^[0-9a-f]{32}$/);
  await expect(loadDeviceFingerprint()).resolves.toBe(fingerprint);
});

it("takes over the saved login's, and keeps it after logging out", async () => {
  await saveCredentials(saved);
  await expect(loadDeviceFingerprint()).resolves.toBe('saved-fp');
  await clearCredentials();
  await expect(loadDeviceFingerprint()).resolves.toBe('saved-fp');
});

it("leaves the mock account's fingerprint alone", async () => {
  await saveCredentials({ ...saved, fingerPrint: MOCK_FINGER_PRINT });
  await expect(loadDeviceFingerprint()).resolves.toMatch(/^[0-9a-f]{32}$/);
});

it('still gives one for this login when storage fails', async () => {
  jest
    .spyOn(SecureStore, 'getItemAsync')
    .mockRejectedValueOnce(new Error('keychain'));
  await expect(loadDeviceFingerprint()).resolves.toMatch(/^[0-9a-f]{32}$/);
});
