import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  Form,
  FormButton,
  FormNumberField,
  FormScreen,
  FormSection,
  FormToggle,
} from 'components/Form';
import { toast } from 'components/Toast';
import { getSettings, setSetting, useSettings } from 'data/settings';
import { NotificationSettings as Settings } from 'data/types/state';
import { t } from 'helpers/i18n';
import {
  newContentToggles,
  notificationToggles,
  syncedToggles,
  type NotificationToggle,
} from 'helpers/notificationToggles';
import { openSystemSettings } from 'helpers/systemSettings';
import useNotificationPermission from 'hooks/useNotificationPermission';
import { SettingsStackParams } from 'navigation/types';
import { isAndroid, isApple, isElectron } from 'helpers/platform';
import { checksForUpdates } from 'services/updateNotifications';
import DeviceInfo from 'constants/DeviceInfo';

type Props = NativeStackScreenProps<
  SettingsStackParams,
  'NotificationSettings'
>;

// Grades and the assignment changes follow deadline reminders.
const assignmentToggles = [
  'grades',
  'deadlineChanges',
  'groupSubmissions',
] as const satisfies NotificationToggle[];

const NotificationSettings: React.FC<Props> = () => {
  const notifications = useSettings(settings => settings.notifications);
  const {
    permission,
    request,
    exactAlarms,
    requestExact,
    backgroundRefresh,
    liveActivities,
  } = useNotificationPermission();
  const showLiveActivity =
    notifications.classReminders && DeviceInfo.hasScheduledLiveActivities();
  // On, but turned off for learnX in the system settings.
  const liveActivityBlocked =
    showLiveActivity &&
    notifications.classLiveActivity &&
    liveActivities === false;
  const showExact =
    (notifications.deadlineReminders || notifications.classReminders) &&
    exactAlarms === false;

  // On the settings as they are now: a number field can apply its number while
  // another row is changed.
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setSetting('notifications', {
      ...getSettings().notifications,
      [key]: value,
    });

  /**
   * Turning one on asks for the permission. It stays on even if that's
   * denied: it's the user's choice, and it starts working once notifications
   * are allowed in the system settings.
   */
  const handleToggle = async (key: NotificationToggle, value: boolean) => {
    set(key, value);
    if (value && !(await request())) {
      toast(t('notificationPermissionDenied'), 'error');
    }
  };

  const renderToggle = (key: NotificationToggle) => (
    <FormToggle
      key={key}
      testID={`notifications-${key}`}
      icon={notificationToggles[key].icon}
      title={notificationToggles[key].title()}
      value={notifications[key]}
      onValueChange={value => handleToggle(key, value)}
    />
  );

  // Only where learnX updates itself: the APKs and the Windows and Linux app.
  const showUpdates = checksForUpdates();

  const isOn = (key: NotificationToggle) =>
    notifications[key] && (key !== 'appUpdates' || showUpdates);
  const anyOn = (Object.keys(notificationToggles) as NotificationToggle[]).some(
    isOn,
  );

  /**
   * Something is on that can't show: said first, with a way to fix it. While
   * the system still lets the app ask, the button asks; otherwise it opens
   * the system settings.
   */
  const blocked = permission !== null && permission !== 'granted' && anyOn;

  /**
   * The system doesn't let the background sync run, so what it finds can't
   * be notified about while learnX is closed. Low Power Mode is left out:
   * it's on for every app and ends by itself.
   */
  const syncBlocked =
    !blocked &&
    (backgroundRefresh === 'off' || backgroundRefresh === 'managed') &&
    syncedToggles.some(isOn);

  return (
    <FormScreen>
      <Form testID="notification-settings">
        {blocked && (
          <FormSection footer={t('notificationsOffCaption')}>
            <FormButton
              testID="notifications-turn-on"
              icon="notificationsOff"
              title={t('turnOnNotifications')}
              onPress={() =>
                permission === 'denied'
                  ? openSystemSettings('notifications')
                  : request()
              }
            />
          </FormSection>
        )}
        {syncBlocked && (
          <FormSection
            footer={
              isAndroid()
                ? t('backgroundUsageRestrictedCaption')
                : backgroundRefresh === 'managed'
                  ? t('backgroundRefreshManagedCaption')
                  : t('backgroundRefreshOffCaption')
            }
          >
            {/* Screen Time or device management decides; nothing to open. */}
            {backgroundRefresh === 'off' && (
              <FormButton
                testID="background-refresh-turn-on"
                icon="backgroundRefreshOff"
                title={
                  isAndroid()
                    ? t('allowBackgroundUsage')
                    : t('turnOnBackgroundRefresh')
                }
                onPress={() => openSystemSettings('backgroundRefresh')}
              />
            )}
          </FormSection>
        )}
        <FormSection
          title={t('setupNewContent')}
          footer={
            isElectron()
              ? t('electronNotificationsCaption')
              : DeviceInfo.isMac()
                ? t('macNotificationsCaption')
                : t('notificationsCaption')
          }
        >
          {newContentToggles.map(renderToggle)}
        </FormSection>
        {/* Classes before assignments, as in Settings › Calendar. */}
        <FormSection
          title={t('schedule')}
          footer={[
            t('notifyClassRemindersCaption'),
            showLiveActivity &&
              t(
                !liveActivityBlocked
                  ? 'liveActivityCaption'
                  : blocked
                    ? 'liveActivitiesAndNotificationsOffCaption'
                    : 'liveActivitiesOffCaption',
              ),
          ]
            .filter(Boolean)
            .join('\n\n')}
        >
          {renderToggle('classReminders')}
          {notifications.classReminders && (
            <FormNumberField
              title={t('classReminderOffset')}
              value={notifications.classReminderOffset}
              onValueChange={value => set('classReminderOffset', value)}
            />
          )}
          {showLiveActivity && (
            <FormToggle
              testID="notifications-classLiveActivity"
              title={t('liveActivity')}
              value={notifications.classLiveActivity}
              onValueChange={value => set('classLiveActivity', value)}
            />
          )}
          {liveActivityBlocked && (
            <FormButton
              testID="live-activities-allow"
              icon="settings"
              title={t('allowLiveActivities')}
              onPress={() => openSystemSettings('liveActivities')}
            />
          )}
        </FormSection>
        <FormSection
          title={t('assignments')}
          footer={[
            isApple()
              ? t('notifyDeadlineRemindersCaption')
              : isElectron()
                ? t('notifyDeadlineRemindersCaptionElectron')
                : t('notifyDeadlineRemindersCaptionAndroid'),
            showExact && t('exactRemindersCaption'),
          ]
            .filter(Boolean)
            .join('\n\n')}
        >
          {renderToggle('deadlineReminders')}
          {notifications.deadlineReminders && (
            <FormNumberField
              title={t('deadlineReminderOffset')}
              value={notifications.deadlineReminderOffset}
              onValueChange={value => set('deadlineReminderOffset', value)}
            />
          )}
          {showExact && (
            <FormButton
              icon="reminder"
              title={t('allowExactReminders')}
              onPress={requestExact}
            />
          )}
          {assignmentToggles.map(renderToggle)}
        </FormSection>
        {showUpdates && (
          <FormSection footer={t('notifyAppUpdatesCaption')}>
            {renderToggle('appUpdates')}
          </FormSection>
        )}
        {/* Windows and Linux ask learnX for no permission to notify. */}
        {!isElectron() && (
          <FormSection footer={t('notificationAccessCaption')}>
            <FormButton
              icon="settings"
              title={t('openSystemSettings')}
              onPress={() => openSystemSettings('notifications')}
            />
          </FormSection>
        )}
      </Form>
    </FormScreen>
  );
};

export default NotificationSettings;
