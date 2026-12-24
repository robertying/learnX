import './src/setupEnv';
import './src/polyfills';

import { AppRegistry, LogBox } from 'react-native';
import { name as appName } from './app.json';
import App from './src/App';
// Sets up dayjs in the app's language for every runtime, also one that never
// renders the app (a bare import, so Metro doesn't inline it).
import './src/helpers/i18n';
import {
  countLoginFailures,
  reportLargestResponse,
  installGlobalErrorHandler,
  installRejectionTracker,
  logJsBundle,
} from './src/services/crashReporting';
import { setUpNotificationActions } from './src/services/notificationActions';
// Defines the background fetch task. A task has to be defined while the bundle
// first runs: a background launch runs only this file, without mounting the
// app. Metro inlines requires, so the import where the task is registered
// (useMainStartup) would load the module only once the app has mounted.
import {
  runInMenuBar,
  watchAssignmentChanges,
} from './src/services/background';
import { watchSurfaces } from './src/services/surfaces';
import { watchUpdates } from './src/services/updateNotifications';
import { withLaunchOptions } from './src/services/launchOptions';
import { followMacActivation } from './src/services/windows';

// Keep LogBox off: its "Open debugger to view warnings" toast covers the tab
// bar and opens a React Native DevTools window when tapped. Read warnings in
// the Metro log instead.
LogBox.ignoreAllLogs(true);

installGlobalErrorHandler();
installRejectionTracker();
// On every launch, background ones too, so Analytics counts the devices on
// each over-the-air update.
logJsBundle();
// Background launches too: most logins are a background sync's.
countLoginFailures();
reportLargestResponse();
// Before the app renders: an action button can launch the app in the
// background, where it may never render.
setUpNotificationActions();
// Keeps what learnX shows outside the app (services/surfaces) in step with
// the data, in this runtime whether or not the app renders.
watchSurfaces();
// So what's checked when the app comes back (a permission changed in System
// Settings) is on the Mac too.
followMacActivation();
// Notifies about grades and moved deadlines the app itself fetches while open.
watchAssignmentChanges();
// The Mac: in the menu bar and syncing while learnX runs, with or without a
// window.
runInMenuBar();
// Checks for a new version where learnX updates itself, and says when one is
// out.
watchUpdates();

// Test runs set the app up with launch arguments (services/launchOptions).
// Created once: React Native calls the function below for every window, and
// each new root component would apply the arguments again.
const LaunchedApp = withLaunchOptions(App);

AppRegistry.registerComponent(appName, () => LaunchedApp);
