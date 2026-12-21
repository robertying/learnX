import { startTransition, useEffect, useState } from 'react';
import { createNativeBottomTabNavigator } from '@bottom-tabs/react-navigation';
import type { SFSymbol } from 'sf-symbols-typescript';
import type { DayPart } from 'helpers/dayPart';
import { t } from 'helpers/i18n';
import { systemIcons } from 'helpers/systemIcons';
import { useTheme } from 'theme';
import { MainTabParams } from './types';
import { useSplitLaidOut } from './NativeSplitView';
import createSidebarSplitNavigator from './SidebarSplitNavigator';
import DeviceInfo from 'constants/DeviceInfo';
import { useDayPart } from 'hooks/useClock';
import useKeyboardShown from 'hooks/useKeyboardShown';
import useMainCommands from 'hooks/useMainCommands';
import useLaunchSheet from 'hooks/useLaunchSheet';
import useMainStartup from 'hooks/useMainStartup';
import useSettingsBadge from 'hooks/useSettingsBadge';
import { renderDetailContainer, TabSplit } from './DetailStack';
import { initialTab, nativeSplit, settingsTab, sidebarSplit } from './layout';
import { SplitTab } from './SplitView';
import {
  AssignmentStack,
  CourseStack,
  FileStack,
  NoticeStack,
  SettingStack,
  TodayStack,
} from './stacks';
import { isAndroid, isApple } from 'helpers/platform';
import { runAfterFirstListDrawn } from 'services/perf';

const MainNativeNavigator = createNativeBottomTabNavigator<MainTabParams>();
const MainSidebarNavigator = createSidebarSplitNavigator<MainTabParams>();

type TabIcon =
  | 'notices'
  | 'assignments'
  | 'files'
  | 'courses'
  | 'settings'
  | DayPart;

// Each tab gives its outline symbol (`systemIcons`) and the filled one for the
// selected tab bar item. The system fills the tab bar's icons, as iOS's own
// apps do, and keeps the outline in a sidebar, as Finder, Mail and Files do,
// where the highlight shows the selected tab: iPad's tab bar turns into one
// (react-native-bottom-tabs is patched to let SwiftUI pick the variant), and
// the Mac's sidebar navigator takes the outline.
const filledSymbols: Record<TabIcon, SFSymbol> = {
  notices: 'bell.fill',
  assignments: 'list.bullet.clipboard.fill',
  files: 'folder.fill',
  courses: 'books.vertical.fill',
  settings: 'gearshape.fill',
  morning: 'sunrise.fill',
  afternoon: 'sun.max.fill',
  evening: 'sunset.fill',
  night: 'moon.stars.fill',
};

// Android's navigation bar shows the outlined Material Symbol, and the filled
// one on the selected tab: vector drawables in android/app/src/main/res/drawable
// (`tab_<symbol>` and `tab_<symbol>_filled`, drawn from the Material Symbols
// font), since the bar loads its icons as images. Only this name points at
// them, so res/raw/learnx_keep.xml keeps them from resource shrinking.
const getTabBarIcon = (icon: TabIcon, focused: boolean) =>
  isApple()
    ? { sfSymbol: focused ? filledSymbols[icon] : systemIcons[icon].ios }
    : { uri: `tab_${systemIcons[icon].android}${focused ? '_filled' : ''}` };

// UIKit only moves the tab bar into the vertical bar when the tab bar
// controller contains the split view, so each tab gets its own split. The JS
// split (Android, the Electron app) holds all the tabs, with a detail stack
// for each. The Mac's sidebar navigator gives each tab its own detail stack
// itself.
const withSplit = (name: keyof MainTabParams, Master: React.ComponentType) =>
  sidebarSplit
    ? Master
    : nativeSplit
      ? () => (
          <TabSplit>
            <Master />
          </TabSplit>
        )
      : () => (
          <SplitTab name={name}>
            <Master />
          </SplitTab>
        );

// Today, Notices, Assignments, Files, Courses, and in a sidebar (Mac, the
// Electron app's navigation pane) Settings. Elsewhere Settings open from
// Today's header: Android's navigation bar holds at most five tabs, and
// iPhone moves a sixth into "More". The first one mounts with the app, the
// rest one by one after it (`useMountedTabCount`).
interface Tab {
  name: keyof MainTabParams;
  component: React.ComponentType;
  title: string;
  /** `dayPart` follows the time of day: sunrise, sun, sunset or moon. */
  icon: TabIcon | 'dayPart';
  testID: string;
}

const tabs: Tab[] = [
  {
    name: initialTab,
    component: withSplit(initialTab, TodayStack),
    title: t('today'),
    icon: 'dayPart',
    testID: 'tab-today',
  },
  {
    name: 'NoticeStack',
    component: withSplit('NoticeStack', NoticeStack),
    title: t('notices'),
    icon: 'notices',
    testID: 'tab-notices',
  },
  {
    name: 'AssignmentStack',
    component: withSplit('AssignmentStack', AssignmentStack),
    title: t('assignments'),
    icon: 'assignments',
    testID: 'tab-assignments',
  },
  {
    name: 'FileStack',
    component: withSplit('FileStack', FileStack),
    title: t('files'),
    icon: 'files',
    testID: 'tab-files',
  },
  {
    name: 'CourseStack',
    component: withSplit('CourseStack', CourseStack),
    title: t('courses'),
    icon: 'courses',
    testID: 'tab-courses',
  },
  ...(settingsTab
    ? ([
        {
          name: 'SettingStack',
          component: withSplit('SettingStack', SettingStack),
          title: t('settings'),
          icon: 'settings',
          testID: 'tab-settings',
        },
      ] satisfies Tab[])
    : []),
];
const mainTabCount = tabs.length;

/**
 * How long the other tabs wait for the first list to be drawn before they
 * mount anyway: a window can open on a page without a list (Settings).
 */
const FIRST_LIST_WAIT_MS = 2000;

// A tab that only mounts once it's selected shows up empty first. Mounting them
// all with the first one would delay it, so the rest follow once its list has
// been drawn (or, for a window that opens on a page without one, after a
// moment), one at a time while idle, in renders that give way to anything the
// user does. Started any earlier, the idle callback runs before the first
// frame on Android, and the next tab's list is built before the first one is
// shown.
const useMountedTabCount = () => {
  const [count, setCount] = useState(1);
  const [firstDrawn, setFirstDrawn] = useState(false);
  const splitLaidOut = useSplitLaidOut();

  useEffect(() => {
    const markDrawn = () => setFirstDrawn(true);
    const timer = setTimeout(markDrawn, FIRST_LIST_WAIT_MS);
    const cancel = runAfterFirstListDrawn(markDrawn);
    return () => {
      clearTimeout(timer);
      cancel();
    };
  }, []);

  useEffect(() => {
    if (
      !firstDrawn ||
      count >= mainTabCount ||
      (nativeSplit && !splitLaidOut)
    ) {
      return;
    }

    const handle = requestIdleCallback(
      () => startTransition(() => setCount(c => c + 1)),
      { timeout: 2000 },
    );
    return () => cancelIdleCallback(handle);
  }, [count, firstDrawn, splitLaidOut]);

  return count;
};

const MainTab = () => {
  const theme = useTheme();
  const mountedTabCount = useMountedTabCount();
  // The window resizes for the keyboard on Android (adjustResize), which would
  // lift the bottom navigation bar on top of it. Material hides it instead.
  const keyboardShown = useKeyboardShown();
  useMainStartup();
  useLaunchSheet();
  useMainCommands();
  const part = useDayPart();
  const getIcon = (tab: Tab) => (tab.icon === 'dayPart' ? part : tab.icon);
  // Settings' badge is on its sidebar row on Mac and in the Electron app's
  // navigation pane, and on its button in Today's header elsewhere; the tab
  // bar shows none.
  const settingsBadge = useSettingsBadge();

  if (sidebarSplit) {
    return (
      <MainSidebarNavigator.Navigator renderDetail={renderDetailContainer}>
        {tabs.map((tab, index) => (
          <MainSidebarNavigator.Screen
            key={tab.name}
            name={tab.name}
            component={tab.component}
            options={{
              lazy: mountedTabCount <= index,
              title: tab.title,
              sfSymbol: systemIcons[getIcon(tab)].ios,
              badge: tab.name === 'SettingStack' && settingsBadge,
              testID: tab.testID,
            }}
          />
        ))}
      </MainSidebarNavigator.Navigator>
    );
  }

  return (
    <MainNativeNavigator.Navigator
      labeled
      sidebarAdaptable={DeviceInfo.isIPad()}
      // Material's baseline otherwise, which doesn't match the headers
      tabBarStyle={
        isAndroid() ? { backgroundColor: theme.colors.card } : undefined
      }
      // Given, so the navigator doesn't blend its own from the theme, which
      // it can't do with system colors: secondaryLabel on iOS, and Material's
      // onSurfaceVariant for an inactive navigation bar item
      tabBarInactiveTintColor={theme.colors.onSurfaceVariant as string}
      // Android: given too, so the selected item's pill follows a switch
      // between light and dark while the app runs. The native bar reads it
      // from the theme only when it's created (the activity handles uiMode
      // changes itself), and kept the light pill, almost white, in the dark
      // bar until a restart.
      activeIndicatorColor={theme.colors.secondaryContainer}
      tabBarHidden={keyboardShown}
    >
      {tabs.map((tab, index) => (
        <MainNativeNavigator.Screen
          key={tab.name}
          name={tab.name}
          component={tab.component}
          options={{
            lazy: mountedTabCount <= index,
            title: tab.title,
            tabBarButtonTestID: tab.testID,
            tabBarIcon: ({ focused }) => getTabBarIcon(getIcon(tab), focused),
            // Only the Electron app's pane has a Settings tab here.
            tabBarBadge:
              tab.name === 'SettingStack' && settingsBadge ? '' : undefined,
          }}
        />
      ))}
    </MainNativeNavigator.Navigator>
  );
};

export default MainTab;
