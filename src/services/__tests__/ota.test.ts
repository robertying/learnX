import * as Updates from 'expo-updates';
import { kvStorage } from 'data/storage';
import {
  OTA_AWAY_MS,
  OTA_CHECK_INTERVAL_MS,
  fetchOtaUpdate,
  resetOtaChecks,
  setOtaAwayMs,
  updateOnReturn,
} from 'services/ota';
import { holdReload, resetReloadHolds } from 'services/reload';
import { RELOAD_LINKS_KEY, setWindowLink } from 'services/windows';

const available = () =>
  jest
    .mocked(Updates.checkForUpdateAsync)
    .mockResolvedValueOnce({ isAvailable: true } as Awaited<
      ReturnType<typeof Updates.checkForUpdateAsync>
    >);

beforeEach(() => {
  jest.replaceProperty(Updates, 'isEnabled', true);
  // The launch check was long enough ago for the next to be due.
  resetOtaChecks(0);
  resetReloadHolds();
});

afterEach(() => {
  setOtaAwayMs();
});

describe('fetchOtaUpdate', () => {
  it('downloads an available update', async () => {
    available();

    await fetchOtaUpdate();

    expect(Updates.fetchUpdateAsync).toHaveBeenCalledTimes(1);
    expect(Updates.reloadAsync).not.toHaveBeenCalled();
  });

  it('asks at most once an interval, counting from launch', async () => {
    jest.useFakeTimers({ now: 10 * OTA_CHECK_INTERVAL_MS });
    resetOtaChecks();

    await fetchOtaUpdate();
    expect(Updates.checkForUpdateAsync).not.toHaveBeenCalled();

    jest.advanceTimersByTime(OTA_CHECK_INTERVAL_MS);
    await Promise.all([fetchOtaUpdate(), fetchOtaUpdate()]);
    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(OTA_CHECK_INTERVAL_MS - 1);
    await fetchOtaUpdate();
    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
  });

  it('keeps running when the server cannot be reached', async () => {
    jest
      .mocked(Updates.checkForUpdateAsync)
      .mockRejectedValueOnce(new Error('offline'));

    await fetchOtaUpdate();

    expect(Updates.fetchUpdateAsync).not.toHaveBeenCalled();
  });

  it('asks again at the next call after a check or a download failed', async () => {
    jest
      .mocked(Updates.checkForUpdateAsync)
      .mockRejectedValueOnce(new Error('offline'));
    await fetchOtaUpdate();

    available();
    jest
      .mocked(Updates.fetchUpdateAsync)
      .mockRejectedValueOnce(new Error('connection lost'));
    await fetchOtaUpdate();
    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(2);

    available();
    await fetchOtaUpdate();
    expect(Updates.fetchUpdateAsync).toHaveBeenCalledTimes(2);

    // That one went through, so the next waits out the interval.
    await fetchOtaUpdate();
    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(3);
  });

  it('does nothing when updates are off (debug builds)', async () => {
    jest.replaceProperty(Updates, 'isEnabled', false);

    await fetchOtaUpdate();

    expect(Updates.checkForUpdateAsync).not.toHaveBeenCalled();
  });
});

describe('updateOnReturn', () => {
  it('checks for an update on return when none is waiting', async () => {
    available();

    await expect(updateOnReturn(OTA_AWAY_MS, false)).resolves.toBe(false);
    await Promise.resolve();

    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
    expect(Updates.fetchUpdateAsync).toHaveBeenCalledTimes(1);
    expect(Updates.reloadAsync).not.toHaveBeenCalled();
  });

  it('keeps a waiting update for later after a short break, and checks for a newer one', async () => {
    await expect(updateOnReturn(OTA_AWAY_MS - 1000, true)).resolves.toBe(false);

    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
    expect(Updates.reloadAsync).not.toHaveBeenCalled();
  });

  it('starts a downloaded update after a break, keeping what the window shows', async () => {
    setWindowLink(undefined, 'learnx://notice/n1');
    jest.mocked(Updates.reloadAsync).mockImplementationOnce(async () => {
      expect(JSON.parse(kvStorage.getItem(RELOAD_LINKS_KEY) as string)).toEqual(
        { '': 'learnx://notice/n1' },
      );
    });

    await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(true);

    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1);
    expect(Updates.checkForUpdateAsync).not.toHaveBeenCalled();
  });

  it('starts it after the break a test sets, and after ten minutes again once unset', async () => {
    setOtaAwayMs(1000);
    await expect(updateOnReturn(999, true)).resolves.toBe(false);
    await expect(updateOnReturn(1000, true)).resolves.toBe(true);

    setOtaAwayMs();
    await expect(updateOnReturn(OTA_AWAY_MS - 1, true)).resolves.toBe(false);
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1);
  });

  it('keeps a downloaded update for a later return while anything holds it', async () => {
    const letFirstGo = holdReload();
    const letSecondGo = holdReload();

    await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(false);
    letFirstGo();
    // Letting go twice doesn't let go of another's hold.
    letFirstGo();
    await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(false);
    expect(Updates.reloadAsync).not.toHaveBeenCalled();
    // A newer update is still asked for meanwhile.
    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);

    letSecondGo();
    await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(true);
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1);
  });

  it('carries on when the update cannot start, without keeping the links', async () => {
    jest
      .mocked(Updates.reloadAsync)
      .mockRejectedValueOnce(new Error('no update'));

    await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(false);
    expect(kvStorage.getItem(RELOAD_LINKS_KEY)).toBeNull();
  });

  it('does nothing when updates are off (debug builds)', async () => {
    jest.replaceProperty(Updates, 'isEnabled', false);

    await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(false);

    expect(Updates.checkForUpdateAsync).not.toHaveBeenCalled();
    expect(Updates.reloadAsync).not.toHaveBeenCalled();
  });
});
