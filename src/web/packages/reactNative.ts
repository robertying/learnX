// React Native in the Electron app is React Native Web, with Apple's color
// functions, which the iOS components call as they load, as CSS variables
// (src/web/systemColors). React Native Web's exports can't be added to once
// loaded, so `react-native` resolves here instead: as itself in Jest, and as
// `react-native-web/dist/index`, where Expo's transform points every import
// of `react-native` it has no single module for, in Metro. This file names
// React Native Web's index with its extension, which no alias matches.
export * from 'react-native-web/dist/index.js';
export { DynamicColorIOS, PlatformColor } from '../systemColors';
