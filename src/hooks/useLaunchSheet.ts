import { useEffect, useEffectEvent } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppStateStore } from 'data/appState';
import { getWhatsNewContext, findWhatsNewSince } from 'helpers/whatsNew';
import { nativeSplit } from 'navigation/layout';
import { useSplitLaidOut } from 'navigation/NativeSplitView';
import type { RootStackParams } from 'navigation/types';

// What happened earlier in this run of the app, before the main UI showed.
let loginShown = false;
let openedFromOutside = false;

/** The login screen showed in this run: a set-up page may follow it. */
export const noteLoginShown = () => {
  loginShown = true;
};

/**
 * A notification, widget row, link or Spotlight result opened the app (or
 * something in it): no sheet covers what it opened.
 */
export const noteOpenedFromOutside = () => {
  openedFromOutside = true;
};

/** Whether something from outside the app opened in this run. */
export const wasOpenedFromOutside = () => openedFromOutside;

/** For tests. */
export const resetLaunchNotes = () => {
  loginShown = false;
  openedFromOutside = false;
};

export type LaunchSheet = 'Setup' | 'WhatsNew';

/**
 * Which sheet the main UI opens with, if any. The set-up page shows until
 * it's been seen: after the first login, or on an update from a version
 * that didn't have it (it waits for a launch not opened from outside).
 * Otherwise What's New shows for the newest release since the one last seen
 * (`findWhatsNewSince`), unless the app was opened from outside.
 */
export const pickLaunchSheet = ({
  setupSeen,
  loginShown: afterLogin,
  openedFromOutside: fromOutside,
  hasWhatsNew,
}: {
  setupSeen: boolean;
  loginShown: boolean;
  openedFromOutside: boolean;
  hasWhatsNew: boolean;
}): LaunchSheet | null => {
  if (!setupSeen && afterLogin) {
    return 'Setup';
  }
  if (fromOutside) {
    return null;
  }
  if (!setupSeen) {
    return 'Setup';
  }
  return hasWhatsNew ? 'WhatsNew' : null;
};

// Lets Today draw and a tap that launched the app arrive first.
const delay = 1000;

/**
 * Opens the set-up page or What's New once the main UI has shown (see
 * `pickLaunchSheet`). Each marks itself seen when it opens.
 */
const useLaunchSheet = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParams>>();

  const open = useEffectEvent(() => {
    const { setupSeen, whatsNewSeenVersion } = useAppStateStore.getState();
    const context = getWhatsNewContext();
    const whatsNew = findWhatsNewSince(whatsNewSeenVersion, context);
    const sheet = pickLaunchSheet({
      setupSeen,
      loginShown,
      openedFromOutside,
      hasWhatsNew: !!whatsNew,
    });
    if (sheet === 'Setup') {
      // Logged in before this version (an update): What's New follows on
      // the next launch.
      navigation.navigate('Setup', loginShown ? undefined : { update: true });
    } else if (sheet === 'WhatsNew' && whatsNew) {
      navigation.navigate('WhatsNewStack', {
        screen: 'WhatsNew',
        params: { version: whatsNew.version },
      });
    }
  });

  // On iOS the wait starts once the tabs' splits are on screen, which can
  // take a while on a slow first launch.
  const laidOut = useSplitLaidOut() || !nativeSplit;
  useEffect(() => {
    if (!laidOut) {
      return;
    }
    const timer = setTimeout(open, delay);
    return () => clearTimeout(timer);
  }, [laidOut]);
};

export default useLaunchSheet;
