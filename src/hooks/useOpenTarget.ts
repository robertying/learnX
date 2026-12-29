import {
  useNavigation,
  type NavigatorScreenParams,
} from '@react-navigation/native';
import { settingsTab } from 'navigation/layout';
import type { MainTabParams } from 'navigation/types';
import { OpenTarget, getTargetUrl, targetRoutes } from 'helpers/openTarget';
import { noteOpenedFromOutside } from 'hooks/useLaunchSheet';
import { setPendingTarget } from 'hooks/usePendingTarget';
import { useWindow } from 'hooks/useWindow';
import { setWindowLink } from 'services/windows';

/**
 * Opens what a tapped notification, widget row or Spotlight result points
 * to: the item's detail, its list, or Today; or the Schedule (the Electron
 * app's Jump List), which Today opens once it's shown; or Settings, for a new
 * version. `restored` is for what a window showed before and comes back to
 * (after a reload of the JS, or when the system brings the app back): nobody
 * asked for it from outside, so the launch's sheet still shows
 * (`hooks/useLaunchSheet`), and it's there without sliding in.
 */
const useOpenTarget = () => {
  const navigation = useNavigation();
  const { windowId } = useWindow();

  return (target: OpenTarget, { restored = false } = {}) => {
    if (!restored) {
      noteOpenedFromOutside();
    }
    if (target.type === 'update') {
      setPendingTarget(null, windowId);
      // Remembered, as an item is below: the tap that brings the app back can
      // start a waiting over-the-air update, and Settings opens after it.
      setWindowLink(windowId, getTargetUrl(target));
      // Without a Settings tab (the phones), Settings opens on Today's stack,
      // as Today's header button opens it.
      return navigation.navigate('MainTab', {
        screen: settingsTab ? 'SettingStack' : 'TodayStack',
        params: { screen: 'Settings', pop: true },
      });
    }
    if (target.type === 'today' || target.type === 'schedule') {
      setWindowLink(windowId, getTargetUrl({ type: 'today' }));
      setPendingTarget(
        target.type === 'schedule' ? { type: 'schedule', id: 'week' } : null,
        windowId,
      );
      return navigation.navigate('MainTab', {
        screen: 'TodayStack',
        params: { screen: 'Today', pop: true },
      });
    }
    // The list opens the item, as a tap on it would, so it lands in the
    // detail pane of a split view and on top of the list on a phone.
    setPendingTarget(target.id ? { ...target, restored } : null, windowId);
    // Remembered now rather than once the item's page shows, for a reload
    // that starts before then (`services/windows`).
    setWindowLink(windowId, getTargetUrl(target));
    const { tab, list } = targetRoutes[target.type];
    // Each tab with its own list; TypeScript can't pair the two unions.
    return navigation.navigate('MainTab', {
      screen: tab,
      params: { screen: list, pop: true },
    } as NavigatorScreenParams<MainTabParams>);
  };
};

export default useOpenTarget;
