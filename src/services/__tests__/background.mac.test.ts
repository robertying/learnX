import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import DeviceInfo from 'constants/DeviceInfo';
import { assignmentsQuery, filesQuery, noticesQuery } from 'data/content';
import { mockCurrentSemester } from 'data/mock';
import {
  defaultMockNetworkConfig,
  setMockNetworkConfig,
} from 'data/mockSource';
import { buildCoursesQuery } from 'data/queries';
import { queryClient } from 'data/queryClient';
import { ensureSession } from 'data/source';
import { useSyncLogStore } from 'data/syncLog';
import { setCurrentSemester } from 'data/userData';
import { t } from 'helpers/i18n';
import { MenuBar } from 'modules/menubar';
import {
  MAC_LAUNCH_SYNC_DELAY_MS,
  SYNC_BUDGET_MS,
  runInMenuBar,
  setUpBackgroundFetch,
} from 'services/background';
import { logEvent } from 'services/crashReporting';
import { checkForUpdate } from 'services/updateNotifications';

jest.mock('expo-background-task', () => ({
  BackgroundTaskResult: { Success: 1, Failed: 2 },
  registerTaskAsync: jest.fn(),
}));
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));
jest.mock('modules/menubar', () => ({
  MenuBar: {
    showItem: jest.fn(() => Promise.resolve()),
    waitForNetwork: jest.fn(() => Promise.resolve()),
    addListener: jest.fn(),
  },
}));
jest.mock('services/updateNotifications', () => ({
  checkForUpdate: jest.fn(() => Promise.resolve()),
}));
jest.mock('services/crashReporting', () => ({
  logEvent: jest.fn(),
  recordError: jest.fn(),
  setCustomKey: jest.fn(),
}));
jest.mock('data/source', () => ({
  dataSource: require('data/mockSource').mockSource,
  ensureSession: jest.fn(() => Promise.resolve()),
}));
jest.mock('data/credentials', () => ({
  ...jest.requireActual('data/credentials'),
  loadCredentials: () =>
    Promise.resolve({
      username: 'user',
      password: 'password',
      fingerPrint: 'fp',
    }),
}));

// Defined on import; read before the calls are cleared.
const backgroundTask = jest.mocked(TaskManager.defineTask).mock.calls[0][1];

// A fresh module: the Mac's timer is started once per JS runtime.
it('syncs on its own timer on the Mac, with more time than a system task', async () => {
  jest.spyOn(DeviceInfo, 'isMac').mockReturnValue(true);
  setMockNetworkConfig({ ...defaultMockNetworkConfig, latency: 'none' });
  setCurrentSemester(mockCurrentSemester);
  await queryClient.fetchQuery(buildCoursesQuery(mockCurrentSemester));
  await queryClient.fetchQuery(noticesQuery(mockCurrentSemester));
  await queryClient.fetchQuery(assignmentsQuery(mockCurrentSemester));
  await queryClient.fetchQuery(filesQuery(mockCurrentSemester));

  jest.useFakeTimers();
  // Logging in takes longer than a system task's whole budget.
  jest
    .mocked(ensureSession)
    .mockImplementation(
      () => new Promise(resolve => setTimeout(resolve, SYNC_BUDGET_MS + 5_000)),
    );
  runInMenuBar();
  // Safe to call again; the system's task isn't scheduled on the Mac.
  runInMenuBar();
  await setUpBackgroundFetch();
  expect(BackgroundTask.registerTaskAsync).not.toHaveBeenCalled();
  expect(MenuBar!.showItem).toHaveBeenCalledTimes(1);
  expect(MenuBar!.showItem).toHaveBeenCalledWith({
    open: t('trayOpen'),
    checkForNewContent: t('trayCheckForNewContent'),
    quit: t('trayQuit'),
  });

  // Started with no window, as at login: one sync soon after.
  await jest.advanceTimersByTimeAsync(MAC_LAUNCH_SYNC_DELAY_MS - 1);
  expect(checkForUpdate).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
  expect(checkForUpdate).toHaveBeenCalledTimes(1);

  // Then every 15 minutes from the start.
  await jest.advanceTimersByTimeAsync(
    15 * 60_000 - MAC_LAUNCH_SYNC_DELAY_MS - 1,
  );
  expect(checkForUpdate).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(1);
  expect(checkForUpdate).toHaveBeenCalledTimes(2);

  // A system task that comes during the run waits for it instead of
  // starting another.
  const task = backgroundTask({} as never);
  await jest.advanceTimersByTimeAsync(SYNC_BUDGET_MS + 10_000);
  expect(await task).toBe(BackgroundTask.BackgroundTaskResult.Success);
  expect(checkForUpdate).toHaveBeenCalledTimes(2);
  expect(useSyncLogStore.getState().runs).toEqual([
    expect.objectContaining({ status: 'synced' }),
    expect.objectContaining({ status: 'synced' }),
  ]);
  expect(logEvent).toHaveBeenCalledWith(
    'background_sync',
    expect.objectContaining({ trigger: 'timer', status: 'synced' }),
  );

  // One timer, however often it was started.
  await jest.advanceTimersByTimeAsync(15 * 60_000);
  expect(checkForUpdate).toHaveBeenCalledTimes(3);

  // Check for New Content in the menu bar item's menu.
  await jest.advanceTimersByTimeAsync(SYNC_BUDGET_MS + 10_000);
  expect(MenuBar!.addListener).toHaveBeenCalledTimes(1);
  const [event, onCheck] = jest.mocked(MenuBar!.addListener).mock.calls[0];
  expect(event).toBe('onCheckForNewContent');
  (onCheck as () => void)();
  await jest.advanceTimersByTimeAsync(SYNC_BUDGET_MS + 10_000);
  expect(checkForUpdate).toHaveBeenCalledTimes(4);
});

it('leaves the sync to the window when learnX starts with one', async () => {
  jest.useFakeTimers();
  await jest.isolateModulesAsync(async () => {
    jest
      .spyOn(require('constants/DeviceInfo').default, 'isMac')
      .mockReturnValue(true);
    const background = require('services/background');
    const { registerWindow } = require('services/windows');
    const updates = require('services/updateNotifications');
    registerWindow('window');
    background.runInMenuBar();
    await jest.advanceTimersByTimeAsync(MAC_LAUNCH_SYNC_DELAY_MS);
    expect(updates.checkForUpdate).not.toHaveBeenCalled();
    // The timer still runs.
    await jest.advanceTimersByTimeAsync(15 * 60_000);
    expect(updates.checkForUpdate).toHaveBeenCalledTimes(1);
  });
});

it('waits for the network before a sync, with one sync waiting at a time', async () => {
  jest.useFakeTimers();
  await jest.isolateModulesAsync(async () => {
    jest
      .spyOn(require('constants/DeviceInfo').default, 'isMac')
      .mockReturnValue(true);
    const background = require('services/background');
    const { registerWindow } = require('services/windows');
    const updates = require('services/updateNotifications');
    const { waitForNetwork } = require('modules/menubar').MenuBar;
    registerWindow('window');
    let connect!: () => void;
    waitForNetwork.mockReturnValueOnce(
      new Promise<void>(resolve => (connect = resolve)),
    );
    background.runInMenuBar();
    // Two runs come due without a network.
    await jest.advanceTimersByTimeAsync(30 * 60_000);
    expect(waitForNetwork).toHaveBeenCalledTimes(1);
    expect(updates.checkForUpdate).not.toHaveBeenCalled();
    connect();
    await jest.advanceTimersByTimeAsync(0);
    expect(updates.checkForUpdate).toHaveBeenCalledTimes(1);
    // With one, the timer's next run starts at once.
    await jest.advanceTimersByTimeAsync(15 * 60_000);
    expect(updates.checkForUpdate).toHaveBeenCalledTimes(2);
  });
});
