import * as Notifications from 'expo-notifications';
import { t } from 'helpers/i18n';
import { isItemType, ItemTarget, OpenTarget } from 'helpers/openTarget';
import { buildImmediateTrigger } from 'services/scheduledNotifications';
import { isAndroid } from 'helpers/platform';
import BackgroundRefresh, {
  type BackgroundRefreshState,
} from 'modules/background';

/**
 * Action buttons a notification shows, by what it is about. Identifiers
 * mustn't contain `:` or `-`.
 */
export const notificationCategories = {
  /** One new or changed item: Favorite, Archive. */
  item: 'contentItem',
  /** Several items of one kind in one course: Archive All. */
  items: 'contentItems',
  /** A deadline reminder: Remind Later, Archive. */
  deadline: 'deadlineReminder',
} as const;

export const notificationActions = {
  favorite: 'favorite',
  archive: 'archive',
  remindLater: 'remindLater',
} as const;

/** Android channels, so users can mute new content and keep reminders. */
export const notificationChannels = {
  content: 'content',
  deadlines: 'deadlines',
  classes: 'classes',
  updates: 'updates',
} as const;

export type NotificationPermission = 'granted' | 'undetermined' | 'denied';

const toPermission = (
  response: Notifications.NotificationPermissionsStatus,
): NotificationPermission => {
  if (
    response.granted ||
    response.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
  ) {
    return 'granted';
  }
  return response.canAskAgain ? 'undetermined' : 'denied';
};

/**
 * Creates the Android channels. Android 13 only asks for the permission once
 * a channel exists.
 */
const setUpChannels = async () => {
  if (!isAndroid()) {
    return;
  }
  await Promise.all([
    Notifications.setNotificationChannelAsync(notificationChannels.content, {
      name: t('notificationChannelContent'),
      description: t('notificationChannelContentDescription'),
      importance: Notifications.AndroidImportance.DEFAULT,
    }),
    Notifications.setNotificationChannelAsync(notificationChannels.deadlines, {
      name: t('notificationChannelDeadlines'),
      description: t('notificationChannelDeadlinesDescription'),
      importance: Notifications.AndroidImportance.HIGH,
    }),
    Notifications.setNotificationChannelAsync(notificationChannels.classes, {
      name: t('notificationChannelClasses'),
      description: t('notificationChannelClassesDescription'),
      importance: Notifications.AndroidImportance.HIGH,
    }),
    Notifications.setNotificationChannelAsync(notificationChannels.updates, {
      name: t('notificationChannelUpdates'),
      description: t('notificationChannelUpdatesDescription'),
      importance: Notifications.AndroidImportance.DEFAULT,
    }),
  ]);
};

/**
 * Registers the action buttons, in the app's language. Actions that don't
 * open the app are handled by `services/notificationActions`.
 */
const setUpCategories = async () => {
  const inBackground = { opensAppToForeground: false };
  const archive = {
    identifier: notificationActions.archive,
    buttonTitle: t('archive'),
    options: inBackground,
  };
  // One at a time: expo-notifications reads, changes and writes the whole
  // set for each, so categories set at once overwrite each other.
  await Notifications.setNotificationCategoryAsync(
    notificationCategories.item,
    [
      {
        identifier: notificationActions.favorite,
        buttonTitle: t('favorite'),
        options: inBackground,
      },
      archive,
    ],
  );
  await Notifications.setNotificationCategoryAsync(
    notificationCategories.items,
    [{ ...archive, buttonTitle: t('notificationArchiveAll') }],
  );
  await Notifications.setNotificationCategoryAsync(
    notificationCategories.deadline,
    [
      {
        identifier: notificationActions.remindLater,
        buttonTitle: t('notificationRemindLater'),
        options: inBackground,
      },
      archive,
    ],
  );
};

/**
 * Shows notifications that arrive while the app is open, e.g. a deadline
 * reminder, and keeps the Android channel names and the action buttons in the
 * app's language.
 */
export const configureNotifications = async () => {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  await Promise.allSettled([setUpChannels(), setUpCategories()]);
};

export const getNotificationPermission = async () =>
  toPermission(await Notifications.getPermissionsAsync());

const permissionListeners = new Set<() => void>();

/**
 * Calls `listener` after each answer to a request for the permission,
 * wherever in the app it was asked, so what shows the permission doesn't wait
 * for the app to come back to the front. Returns a function that stops it.
 */
export const onPermissionAnswered = (listener: () => void) => {
  permissionListeners.add(listener);
  return () => {
    permissionListeners.delete(listener);
  };
};

/** Asks for the permission if the system still lets the app ask. */
export const requestNotificationPermission = async () => {
  await setUpChannels();
  const response = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowSound: true, allowBadge: false },
  });
  permissionListeners.forEach(listener => listener());
  return toPermission(response);
};

/**
 * Whether reminders go off at their exact time. Android 12 and later can
 * hold them back while the phone is idle unless the user allows exact alarms
 * (Android 14 doesn't allow them by default); always true elsewhere.
 */
export const canScheduleExactAlarms = async () => {
  if (!isAndroid()) {
    return true;
  }
  try {
    return (await Notifications.getExactAlarmPermissionsAsync()).granted;
  } catch {
    return false;
  }
};

/**
 * Whether the system lets the background sync run, which is what finds new
 * content to notify about while learnX isn't open. `on` where there's
 * nothing to check (the Electron app) or the check fails.
 */
export const getBackgroundRefreshState =
  async (): Promise<BackgroundRefreshState> => {
    try {
      return (await BackgroundRefresh?.getState()) ?? 'on';
    } catch {
      return 'on';
    }
  };

/**
 * Opens the system page that allows exact alarms (Android 12 and later) and
 * resolves when the user comes back, to whether they're allowed.
 */
export const requestExactAlarms = async () =>
  !isAndroid() ||
  (await Notifications.requestExactAlarmPermissionsAsync()).granted;

/**
 * Posts a notification now. `ids` are the items a notification about several
 * of them covers, for its Archive All button.
 */
export const postNotification = (
  content: {
    title: string;
    /** The course, between the title and the body (Android's subtext). */
    subtitle?: string;
    body: string;
    /** Groups notifications in the iOS notification center. */
    threadId?: string;
    target: ItemTarget;
    ids?: string[];
  },
  channelId: string = notificationChannels.content,
) =>
  Notifications.scheduleNotificationAsync({
    content: {
      title: content.title,
      subtitle: content.subtitle,
      body: content.body,
      ...(content.threadId ? { threadIdentifier: content.threadId } : {}),
      data: { ...content.target, ...(content.ids ? { ids: content.ids } : {}) },
      categoryIdentifier: content.target.id
        ? notificationCategories.item
        : content.ids?.length
          ? notificationCategories.items
          : undefined,
    },
    trigger: buildImmediateTrigger(channelId),
  });

/** What one of our notifications carries. */
export interface NotificationData extends ItemTarget {
  /** The items a notification about several of them covers. */
  ids?: string[];
  /** A deadline reminder's deadline, in milliseconds. */
  deadline?: number;
  /** A deadline reminder's kind (`ReminderKind` in services/deadlineReminders). */
  kind?: string;
  /** A deadline reminder's assignment name, for Remind Later. */
  title?: string;
}

/**
 * The data of a notification response. A response that reaches the Android
 * background task isn't mapped by expo-notifications, and has the data as a
 * JSON string.
 */
const getResponseData = (
  response: Notifications.NotificationResponse,
): Record<string, unknown> | null => {
  const content = response.notification?.request?.content as
    | (Notifications.NotificationContent & { dataString?: string })
    | undefined;
  if (content?.data && typeof content.data === 'object') {
    return content.data as Record<string, unknown>;
  }
  if (typeof content?.dataString === 'string') {
    try {
      const data: unknown = JSON.parse(content.dataString);
      return data && typeof data === 'object'
        ? (data as Record<string, unknown>)
        : null;
    } catch {}
  }
  return null;
};

/** The data a notification carries, if it is one of ours. */
export const getNotificationData = (
  response: Notifications.NotificationResponse,
): NotificationData | null => {
  const data = getResponseData(response);
  if (!data || typeof data.type !== 'string' || !isItemType(data.type)) {
    return null;
  }
  return {
    type: data.type as ItemTarget['type'],
    id: typeof data.id === 'string' ? data.id : undefined,
    ids:
      Array.isArray(data.ids) && data.ids.every(id => typeof id === 'string')
        ? (data.ids as string[])
        : undefined,
    deadline: typeof data.deadline === 'number' ? data.deadline : undefined,
    kind: typeof data.kind === 'string' ? data.kind : undefined,
    title: typeof data.title === 'string' ? data.title : undefined,
  };
};

/** The target a notification carries, if it is one of ours. */
export const getNotificationTarget = (
  response: Notifications.NotificationResponse,
): OpenTarget | null => {
  // A class reminder opens its course, or Today; a new version, Settings.
  const raw = getResponseData(response);
  if (raw?.type === 'today' || raw?.type === 'update') {
    return { type: raw.type };
  }
  if (raw?.type === 'course' && typeof raw.id === 'string') {
    return { type: 'course', id: raw.id };
  }
  const data = getNotificationData(response);
  return data ? { type: data.type, id: data.id } : null;
};
