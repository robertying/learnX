// The Electron app (a web build). The browser has crypto and URL already;
// requests to Tsinghua's servers go through Electron's main process; alerts,
// which React Native Web leaves out, are Fluent dialogs (src/web/alert); and
// the app's state follows the window's focus, not only the page's visibility
// (src/web/appState). Apple's color APIs come with `react-native` itself
// (src/web/packages/reactNative.ts).
import { installElectronFetch } from './web/fetch';
import { Alert } from './web/alert';
import { installAppState } from './web/appState';

installElectronFetch();
const ReactNative = require('react-native');
// React Native Web exports its own (empty) Alert, read-only, so its method is
// what's replaced.
ReactNative.Alert.alert = Alert.alert;
// Its AppState is a class with static members, replaced the same way.
installAppState(ReactNative.AppState);

import 'react-native-gesture-handler';
