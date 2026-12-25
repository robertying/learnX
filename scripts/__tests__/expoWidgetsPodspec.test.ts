// What patches/expo-widgets@*.patch changes in ExpoWidgets.podspec: ActivityKit
// is linked weakly. With a strong link the system stops the app at launch on
// iOS 17, which lacks a symbol the SDK says it has, and the native tests, which
// run on a newer iOS, pass all the same.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const podspec = readFileSync(
  join(__dirname, '../../node_modules/expo-widgets/ios/ExpoWidgets.podspec'),
  'utf8',
);

test('links ActivityKit weakly', () => {
  expect(podspec).toMatch(/^\s*s\.weak_frameworks? = .*'ActivityKit'/m);
  expect(podspec).not.toMatch(/^\s*s\.frameworks? = .*'ActivityKit'/m);
});
