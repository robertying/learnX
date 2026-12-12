// What patches/expo-modules-jsi@58.0.24.patch changes in IRuntimeCompat.h:
// React Native's version comes from react/utils/ReactNativeVersion.h. The
// cxxreact header emits a #warning since React Native 0.89, which the nested
// xcodebuild building the ExpoModulesJSI framework reports as an error line,
// failing every release build.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const header = readFileSync(
  join(
    __dirname,
    '../../node_modules/expo-modules-jsi/apple/Sources/ExpoModulesJSI-Cxx/include/IRuntimeCompat.h',
  ),
  'utf8',
);

test('reads the version header that emits no warning when React Native has it', () => {
  const versionInclude = header
    .split('\n')
    .find(line => /^#include <.*ReactNativeVersion\.h>/.test(line));
  expect(versionInclude).toBe('#include <react/utils/ReactNativeVersion.h>');
});
