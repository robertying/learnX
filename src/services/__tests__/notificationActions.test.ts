import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { initialAuth, useAuthStore } from 'data/auth';
import { restoreQueryCache } from 'data/queryClient';
import { getUserData, resetUserData } from 'data/userData';
import { flushServerActions, setFavorite } from 'data/serverActions';
import {
  cancelDeadlineRemindersOf,
  remindLater,
} from 'services/deadlineReminders';
import { recordError } from 'services/crashReporting';
import {
  handleNotificationAction,
  setUpNotificationActions,
} from 'services/notificationActions';
import { refreshSurfaces } from 'services/surfaces';

jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));
// Defined on import, before clearMocks wipes the call.
const actionTask = jest.mocked(TaskManager.defineTask).mock.calls[0][1];
jest.mock('data/queryClient', () => ({
  restoreQueryCache: jest.fn(async () => {}),
}));
jest.mock('data/serverActions', () => ({
  setFavorite: jest.fn(),
  flushServerActions: jest.fn(async () => {}),
}));
jest.mock('services/deadlineReminders', () => ({
  cancelDeadlineRemindersOf: jest.fn(async () => {}),
  remindLater: jest.fn(async () => {}),
  isReminderKind: jest.requireActual('services/deadlineReminders')
    .isReminderKind,
}));
jest.mock('services/surfaces', () => ({
  refreshSurfaces: jest.fn(async () => {}),
}));
jest.mock('services/crashReporting', () => ({ recordError: jest.fn() }));

const dismiss = jest.mocked(Notifications.dismissNotificationAsync);

const response = (actionIdentifier: string, data: object) =>
  ({
    actionIdentifier,
    notification: {
      request: { identifier: 'notification-1', content: { data } },
    },
  }) as unknown as Notifications.NotificationResponse;
const appState = AppState.currentState;

/** A promise for a mocked step to return, and the function that ends it. */
const pending = () => {
  let finish!: () => void;
  const promise = new Promise<void>(resolve => {
    finish = resolve;
  });
  return { promise, finish };
};

/** Whether `promise` is over once everything that could run by now has. */
const isOver = async (promise: Promise<unknown>) => {
  let over = false;
  void promise.finally(() => {
    over = true;
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  return over;
};

beforeEach(() => {
  resetUserData();
});

afterEach(() => {
  AppState.currentState = appState;
  useAuthStore.setState(initialAuth);
});

it('leaves taps on the notification itself to the app', async () => {
  await handleNotificationAction(
    response(Notifications.DEFAULT_ACTION_IDENTIFIER, {
      type: 'notice',
      id: 'n1',
    }),
  );
  expect(setFavorite).not.toHaveBeenCalled();
  expect(getUserData().archived.notice).toEqual([]);
});

it('ignores notifications that are not ours', async () => {
  await handleNotificationAction(response('archive', { other: true }));
  expect(Object.values(getUserData().archived).flat()).toEqual([]);
  expect(dismiss).not.toHaveBeenCalled();
});

it('favorites the item and sends it when the app is not logged in', async () => {
  await handleNotificationAction(
    response('favorite', { type: 'notice', id: 'n1' }),
  );
  expect(setFavorite).toHaveBeenCalledWith('notice', 'n1', true);
  expect(flushServerActions).toHaveBeenCalledWith({ ensureSession: true });
});

it('favorites only once the cached list is loaded', async () => {
  const cache = pending();
  jest.mocked(restoreQueryCache).mockReturnValueOnce(cache.promise);
  const handled = handleNotificationAction(
    response('favorite', { type: 'notice', id: 'n1' }),
  );
  expect(await isOver(handled)).toBe(false);
  expect(setFavorite).not.toHaveBeenCalled();
  cache.finish();
  await handled;
  expect(setFavorite).toHaveBeenCalledWith('notice', 'n1', true);
});

// Android ends the headless runtime, and iOS suspends the app, once the
// handler is over: what it started and didn't wait for may never finish.
it('is over only once the favorite is sent', async () => {
  const sending = pending();
  jest.mocked(flushServerActions).mockReturnValueOnce(sending.promise);
  const handled = handleNotificationAction(
    response('favorite', { type: 'notice', id: 'n1' }),
  );
  expect(await isOver(handled)).toBe(false);
  sending.finish();
  await handled;
});

it('is over only once the reminders, the cached lists and the surfaces are done, in that order', async () => {
  const steps = [pending(), pending(), pending()];
  jest.mocked(cancelDeadlineRemindersOf).mockReturnValueOnce(steps[0].promise);
  jest.mocked(restoreQueryCache).mockReturnValueOnce(steps[1].promise);
  jest.mocked(refreshSurfaces).mockReturnValueOnce(steps[2].promise);
  const handled = handleNotificationAction(
    response('archive', { type: 'assignment', id: 'a1' }),
  );

  expect(await isOver(handled)).toBe(false);
  expect(restoreQueryCache).not.toHaveBeenCalled();
  steps[0].finish();
  expect(await isOver(handled)).toBe(false);
  expect(restoreQueryCache).toHaveBeenCalled();
  expect(refreshSurfaces).not.toHaveBeenCalled();
  steps[1].finish();
  expect(await isOver(handled)).toBe(false);
  expect(refreshSurfaces).toHaveBeenCalled();
  steps[2].finish();
  await handled;
});

it('archives all the items of a grouped notification', async () => {
  await handleNotificationAction(
    response('archive', { type: 'file', ids: ['f1', 'f2'] }),
  );
  expect(getUserData().archived.file).toEqual(['f1', 'f2']);
  expect(cancelDeadlineRemindersOf).not.toHaveBeenCalled();
});

it('cancels the reminders and refreshes the surfaces for assignments', async () => {
  await handleNotificationAction(
    response('archive', { type: 'assignment', id: 'a1' }),
  );
  expect(getUserData().archived.assignment).toEqual(['a1']);
  expect(cancelDeadlineRemindersOf).toHaveBeenCalledWith(['a1']);
  expect(refreshSurfaces).toHaveBeenCalled();
});

it('puts a reminder off, keeping its kind', async () => {
  const later = response('remindLater', {
    type: 'assignment',
    id: 'a1',
    deadline: 123,
    kind: 'lateDue',
  });
  await handleNotificationAction(later);
  expect(remindLater).toHaveBeenCalledWith(later.notification, {
    id: 'a1',
    deadline: 123,
    kind: 'lateDue',
  });

  await handleNotificationAction(
    response('remindLater', {
      type: 'assignment',
      id: 'a1',
      deadline: 123,
      kind: 'other',
    }),
  );
  expect(jest.mocked(remindLater).mock.calls[1][1]).toEqual({
    id: 'a1',
    deadline: 123,
    kind: undefined,
  });
});

it('dismisses the notification on Android only', async () => {
  await handleNotificationAction(
    response('archive', { type: 'notice', id: 'n1' }),
  );
  expect(dismiss).not.toHaveBeenCalled();

  jest.replaceProperty(Platform, 'OS', 'android');
  await handleNotificationAction(
    response('archive', { type: 'notice', id: 'n2' }),
  );
  expect(dismiss).toHaveBeenCalledWith('notification-1');
});

it('leaves sending a favorite to the app when it can', async () => {
  AppState.currentState = 'active';
  await handleNotificationAction(
    response('favorite', { type: 'notice', id: 'n1' }),
  );
  expect(setFavorite).toHaveBeenCalledWith('notice', 'n1', true);
  expect(flushServerActions).not.toHaveBeenCalled();

  AppState.currentState = 'background';
  useAuthStore.setState({ loggedIn: true });
  await handleNotificationAction(
    response('favorite', { type: 'notice', id: 'n2' }),
  );
  expect(flushServerActions).not.toHaveBeenCalled();
});

it('ignores unknown actions and incomplete data', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await handleNotificationAction(
    response('reply', { type: 'notice', id: 'n1' }),
  );
  expect(dismiss).not.toHaveBeenCalled();

  await handleNotificationAction(
    response('favorite', { type: 'file', ids: ['f1'] }),
  );
  await handleNotificationAction(
    response('remindLater', { type: 'assignment', id: 'a1' }),
  );
  expect(setFavorite).not.toHaveBeenCalled();
  expect(remindLater).not.toHaveBeenCalled();
});

describe('setUpNotificationActions', () => {
  const lastResponse = jest.mocked(Notifications.getLastNotificationResponse);
  const addListener = jest.mocked(
    Notifications.addNotificationResponseReceivedListener,
  );
  const registerTask = jest.mocked(Notifications.registerTaskAsync);

  it('handles the action that launched the app and later ones', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    lastResponse.mockReturnValue(
      response('archive', { type: 'notice', id: 'n1' }),
    );
    setUpNotificationActions();
    await new Promise(process.nextTick);
    expect(getUserData().archived.notice).toEqual(['n1']);
    expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled();
    expect(registerTask).not.toHaveBeenCalled();

    const listener = addListener.mock.calls[0][0];
    listener(response('archive', { type: 'notice', id: 'n2' }));
    await new Promise(process.nextTick);
    expect(getUserData().archived.notice).toEqual(['n1', 'n2']);
  });

  it('leaves a launching tap to the app', () => {
    lastResponse.mockReturnValue(
      response(Notifications.DEFAULT_ACTION_IDENTIFIER, {
        type: 'notice',
        id: 'n1',
      }),
    );
    setUpNotificationActions();
    expect(Notifications.clearLastNotificationResponse).not.toHaveBeenCalled();
  });

  it('registers the background task on Android and records failures', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    lastResponse.mockReturnValue(null);
    registerTask.mockRejectedValueOnce(new Error('no task'));
    setUpNotificationActions();
    expect(registerTask).toHaveBeenCalledWith('NOTIFICATION_ACTION_TASK');
    await new Promise(process.nextTick);
    expect(recordError).toHaveBeenCalledWith(
      new Error('no task'),
      'Registering the notification action task',
    );
  });
});

describe('the Android background task', () => {
  it('handles action responses and records their errors', async () => {
    await actionTask({
      data: response('archive', { type: 'notice', id: 'n1' }),
      error: null,
      executionInfo: {} as never,
    });
    expect(getUserData().archived.notice).toEqual(['n1']);

    jest.mocked(remindLater).mockRejectedValueOnce(new Error('failed'));
    await actionTask({
      data: response('remindLater', {
        type: 'assignment',
        id: 'a',
        deadline: 1,
      }),
      error: null,
      executionInfo: {} as never,
    });
    expect(recordError).toHaveBeenCalledWith(
      new Error('failed'),
      'Handling a notification action',
    );
  });

  it('runs until the action is handled', async () => {
    const sending = pending();
    jest.mocked(flushServerActions).mockReturnValueOnce(sending.promise);
    const task = actionTask({
      data: response('favorite', { type: 'notice', id: 'n1' }),
      error: null,
      executionInfo: {} as never,
    });
    expect(await isOver(Promise.resolve(task))).toBe(false);
    sending.finish();
    await task;
  });

  it('ignores other payloads', async () => {
    await actionTask({
      data: { notification: {} } as never,
      error: null,
      executionInfo: {} as never,
    });
    expect(Object.values(getUserData().archived).flat()).toEqual([]);
  });
});
