import { StyleSheet, View } from 'react-native';
import SystemIcon from 'components/SystemIcon';
import { requestRelogin, useAuthStore } from 'data/auth';
import { useLastSyncAt } from 'data/lastSync';
import { getLoginFailedStatus } from 'helpers/loginFailureText';
import { retriesOnTimer } from 'helpers/loginRetry';
import { t, formatTimeAgo } from 'helpers/i18n';
import { Caption, Text } from 'components/Text';
import { FormSection, FormText, type FormSectionProps } from 'components/Form';
import TextButton from 'components/TextButton';
import { useMinute } from 'hooks/useClock';
import { useTheme } from 'theme';
import Spacing from 'constants/Spacing';

/**
 * What a list says while there's no session: why the saved login failed,
 * with how old the app's data is (`useLastSyncAt`, the same on every
 * screen), or null with a session. Being offline or a
 * server error retries by itself soon (hooks/useReLogin); any other failure
 * needs the user, or is tried again only much later, so it offers to log in
 * again.
 */
export const useSyncStatus = () => {
  const loggedIn = useAuthStore(state => state.loggedIn);
  const loggingIn = useAuthStore(state => state.loggingIn);
  const failure = useAuthStore(state => state.failure);
  const updatedAt = useLastSyncAt();

  // Keeps "updated … ago" current.
  const now = useMinute();

  if (loggedIn || failure === null) {
    return null;
  }

  return {
    icon: failure === 'offline' ? ('offline' as const) : ('error' as const),
    status: loggingIn
      ? t('syncStatusReconnecting')
      : getLoginFailedStatus(failure),
    updated: updatedAt
      ? t('syncStatusUpdated', { time: formatTimeAgo(now, updatedAt) })
      : null,
    canLogIn:
      (failure === 'unrecognized' || !retriesOnTimer(failure)) && !loggingIn,
  };
};

/**
 * One row at the top of a list (its header, so it scrolls with the list)
 * while there's no session: the status with how old the data is under it,
 * and Log In at the end when the login needs the user. Today shows the same
 * row in its Form (`SyncStatusSection`).
 */
const SyncStatus: React.FC = () => {
  const theme = useTheme();
  const sync = useSyncStatus();

  if (!sync) {
    return null;
  }
  const { icon, status, updated, canLogIn } = sync;

  return (
    <View
      testID="sync-status"
      style={[styles.root, { backgroundColor: theme.colors.surfaceVariant }]}
      accessibilityLiveRegion="polite"
    >
      <SystemIcon
        name={icon}
        size={20}
        color={theme.colors.primary}
        style={styles.icon}
      />
      <View style={styles.text}>
        <Text variant="subheadline">{status}</Text>
        {updated ? <Caption>{updated}</Caption> : null}
      </View>
      {canLogIn && (
        <TextButton testID="sync-status-relogin" bold onPress={requestRelogin}>
          {t('syncStatusLogIn')}
        </TextButton>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  icon: {
    marginRight: 12,
  },
  // The status and its time a fixed gap apart, as one block centered in the
  // row.
  text: {
    flex: 1,
    marginRight: Spacing.s,
    gap: 2,
  },
});

/**
 * The same row as the first section of a `Form`, which scrolls under the
 * header like the rest of the Form (Today). Render it only while there's a
 * status (`useSyncStatus`), so that the section after it is the first when
 * it isn't there, with the first section's margin.
 */
export const SyncStatusSection: React.FC<
  Pick<FormSectionProps, 'first' | 'last'>
> = ({ first, last }) => {
  const sync = useSyncStatus();

  if (!sync) {
    return null;
  }

  return (
    <FormSection first={first} last={last}>
      <FormText
        testID="sync-status"
        icon={sync.icon}
        title={sync.status}
        subtitle={sync.updated ?? undefined}
        action={
          sync.canLogIn
            ? {
                title: t('syncStatusLogIn'),
                onPress: requestRelogin,
                testID: 'sync-status-relogin',
              }
            : undefined
        }
      />
    </FormSection>
  );
};

export default SyncStatus;
