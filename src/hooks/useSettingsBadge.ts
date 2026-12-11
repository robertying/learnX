import DeviceInfo from 'constants/DeviceInfo';
import { useAppState } from 'data/appState';
import useAvailableUpdate from 'hooks/useAvailableUpdate';

/**
 * Whether Settings has something new to show: the changelog of the running
 * version, an update, or course information sharing not seen yet.
 */
const useSettingsBadge = () => {
  const newChangelog = useNewChangelog();
  const newUpdate = !!useAvailableUpdate();
  const courseSharingSeen = useAppState(state => state.courseSharingSeen);
  return newChangelog || newUpdate || !courseSharingSeen;
};

/** Whether the running version's changelog hasn't been opened yet. */
export const useNewChangelog = () =>
  useAppState(state => state.changelogSeenVersion !== DeviceInfo.appVersion());

export default useSettingsBadge;
