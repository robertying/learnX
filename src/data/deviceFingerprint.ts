import * as SecureStore from 'expo-secure-store';
import { loadCredentials } from 'data/credentials';
import { generateFingerprint } from 'helpers/fingerprint';
import { MOCK_FINGER_PRINT } from 'helpers/mock';

export const DEVICE_FINGERPRINT_KEY = 'deviceFingerprint';

const options: SecureStore.SecureStoreOptions = {
  // A device restored from this one's backup is another device to the SSO
  // server.
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

/** The fingerprint of the saved login, which the account may already trust. */
const getSavedLoginFingerprint = async () => {
  const fingerPrint = (await loadCredentials())?.fingerPrint;
  return fingerPrint === MOCK_FINGER_PRINT ? undefined : fingerPrint;
};

/**
 * The fingerprint the SSO server knows this device by. An account trusts only
 * so many browsers, each counted by its fingerprint, so every login on a
 * device uses the same one, also after logging out. If storage fails, it's a
 * new one for this login only.
 */
export const loadDeviceFingerprint = async () => {
  try {
    const stored = await SecureStore.getItemAsync(
      DEVICE_FINGERPRINT_KEY,
      options,
    );
    if (stored) {
      return stored;
    }
    const fingerprint =
      (await getSavedLoginFingerprint()) || generateFingerprint();
    await SecureStore.setItemAsync(
      DEVICE_FINGERPRINT_KEY,
      fingerprint,
      options,
    );
    return fingerprint;
  } catch {
    return generateFingerprint();
  }
};
