import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import ActionBar from 'components/ActionBar';
import { Form, FormScreen, FormSection, FormToggle } from 'components/Form';
import { Title } from 'components/Text';
import { toast } from 'components/Toast';
import DeviceInfo from 'constants/DeviceInfo';
import PageColumn from 'constants/PageColumn';
import { setSetupSeen, setWhatsNewSeen } from 'data/appState';
import { setSetting, useSettings } from 'data/settings';
import { getCalendarSettingsTitle } from 'helpers/calendar/details';
import { t } from 'helpers/i18n';
import {
  newContentToggles,
  notificationToggles,
} from 'helpers/notificationToggles';
import {
  useAssignmentSync,
  useCourseScheduleSync,
} from 'hooks/useCalendarSync';
import useNotificationPermission from 'hooks/useNotificationPermission';
import { RootStackParams } from 'navigation/types';
import { isAndroid, isApple, isElectron } from 'helpers/platform';

type Props = NativeStackScreenProps<RootStackParams, 'Setup'>;

/**
 * The page after the first login, where people choose what to turn on:
 * notifications of new content (in the tabs' order), class and deadline
 * reminders and grades, all on here to start with, and syncing the timetable
 * and assignments to the calendar and, on Apple platforms, assignments to
 * Reminders, off unless an earlier version synced them.
 * (Settings has them all off until chosen.) Done saves the choices, closes,
 * and then asks for the permissions they need; notifications chosen stay on
 * if that's denied, and start working once they're allowed. Opened by
 * `useLaunchSheet`, once, also on an update for a user who never saw it.
 */
const Setup: React.FC<Props> = ({ navigation, route }) => {
  const notifications = useSettings(settings => settings.notifications);
  // On after an update if the user synced before.
  const calendarSynced = useSettings(
    settings => settings.assignmentCalendarSync,
  );
  const remindersSynced = useSettings(
    settings => settings.assignmentReminderSync,
  );
  const scheduleSynced = useSettings(settings => settings.courseCalendarSync);
  const { request } = useNotificationPermission();
  const { setSyncEnabled } = useAssignmentSync();
  const { setSyncEnabled: setScheduleSyncEnabled } = useCourseScheduleSync();

  const [choices, setChoices] = useState({
    notices: true,
    assignments: true,
    files: true,
    classReminders: true,
    deadlineReminders: true,
    grades: true,
    schedule: scheduleSynced,
    calendar: calendarSynced,
    reminders: remindersSynced,
  });
  const [closing, setClosing] = useState(false);

  // Seen once shown, however it's closed, and a new user's What's New is
  // this version's. After an update, What's New still shows next launch.
  const update = route.params?.update ?? false;
  useEffect(() => {
    setSetupSeen();
    if (!update) {
      setWhatsNewSeen(DeviceInfo.appVersion());
    }
  }, [update]);

  const choose = (key: keyof typeof choices) => (value: boolean) =>
    setChoices(current => ({ ...current, [key]: value }));

  const toggle = (
    key: Exclude<keyof typeof choices, 'schedule' | 'calendar' | 'reminders'>,
  ) => (
    <FormToggle
      key={key}
      testID={`setup-${key}`}
      icon={notificationToggles[key].icon}
      title={notificationToggles[key].title()}
      value={choices[key]}
      onValueChange={choose(key)}
    />
  );

  const close = () => navigation.goBack();

  /**
   * Saves the choices and closes at once, then asks for what they need in
   * the background: an answer can come late or never. On a Mac the
   * notification request is a banner that can be ignored, and nothing ever
   * answers it.
   */
  const handleDone = () => {
    setClosing(true);
    const { schedule, calendar, reminders, ...chosen } = choices;
    const notify = Object.values(chosen).some(Boolean);
    if (notify) {
      // Kept even if the permission is denied, so they start working once
      // notifications are allowed in the system settings.
      setSetting('notifications', {
        ...notifications,
        ...chosen,
        // A new assignment's deadline moving, or its group submitting it,
        // is news about it too.
        deadlineChanges: chosen.assignments,
        groupSubmissions: chosen.assignments,
      });
    }
    close();
    void allow({
      notify,
      schedule: schedule && !scheduleSynced,
      calendar: calendar && !calendarSynced,
      reminders: reminders && !remindersSynced,
    });
  };

  /**
   * One request at a time, since Android turns down a second while one is
   * showing, with the notification permission last, so an unanswered banner
   * holds nothing back.
   */
  const allow = async (chosen: {
    notify: boolean;
    schedule: boolean;
    calendar: boolean;
    reminders: boolean;
  }) => {
    if (chosen.schedule) {
      await setScheduleSyncEnabled(true);
    }
    if (chosen.calendar) {
      await setSyncEnabled('calendar', true);
    }
    if (chosen.reminders) {
      await setSyncEnabled('reminder', true);
    }
    if (chosen.notify && !(await request())) {
      toast(t('notificationPermissionDenied'), 'error');
    }
  };

  return (
    <FormScreen testID="setup">
      <Title
        variant="largeTitle"
        style={styles.title}
        accessibilityRole="header"
      >
        {t('setupTitle')}
      </Title>
      <Form>
        <FormSection title={t('setupNewContent')}>
          {newContentToggles.map(toggle)}
        </FormSection>
        {/* Classes before assignments, as in Settings › Calendar. */}
        <FormSection title={t('schedule')}>
          {toggle('classReminders')}
        </FormSection>
        <FormSection
          title={t('assignments')}
          footer={isElectron() ? t('setupCaption') : undefined}
        >
          {toggle('deadlineReminders')}
          {toggle('grades')}
        </FormSection>
        {/* Reminders sync is only on iOS, iPadOS and Mac, and the Electron
            app has no calendar to sync to. Classes before assignments, as in
            Settings › Calendar. */}
        {!isElectron() && (
          <FormSection
            title={getCalendarSettingsTitle()}
            footer={t('setupCaption')}
          >
            <FormToggle
              testID="setup-schedule"
              icon="calendar"
              title={t('setupScheduleCalendar')}
              value={choices.schedule}
              onValueChange={choose('schedule')}
            />
            <FormToggle
              testID="setup-calendar"
              icon="assignmentCalendar"
              title={t('setupCalendar')}
              value={choices.calendar}
              onValueChange={choose('calendar')}
            />
            {isApple() && (
              <FormToggle
                testID="setup-reminders"
                icon="reminders"
                title={t('setupReminders')}
                value={choices.reminders}
                onValueChange={choose('reminders')}
              />
            )}
          </FormSection>
        )}
      </Form>
      <ActionBar
        action={{
          label: t('done'),
          testID: 'setup-done',
          disabled: closing,
          onPress: handleDone,
        }}
        secondaryAction={{
          label: t('notNow'),
          testID: 'setup-not-now',
          onPress: close,
        }}
      />
    </FormScreen>
  );
};

const styles = StyleSheet.create({
  title: {
    textAlign: isAndroid() ? 'auto' : 'center',
    paddingHorizontal: PageColumn.margin,
    paddingTop: 34,
    paddingBottom: 10,
  },
});

export default Setup;
