// fingerprint.config.js: the app version that `pnpm bump` moves, the
// committed build number and patches of JS-only packages aren't part of the
// native fingerprint, so a bump keeps ota-fingerprint.json valid and a
// JS-only release keeps its runtime version.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Config, FileHookTransformFunction } from '@expo/fingerprint';

const config = require('../../fingerprint.config.js') as Config & {
  escapeGlob: (path: string) => string;
  fileHookTransform: FileHookTransformFunction;
  hasNativeCode: (packageJson: object, files: string[]) => boolean;
  listJsOnlyPatches: (root?: string) => string[];
  parsePatchName: (
    fileName: string,
  ) => { name: string; version: string } | null;
};
const { fileHookTransform, hasNativeCode, listJsOnlyPatches, parsePatchName } =
  config;

/** The text the fingerprint hashes for a file read in `size`-byte chunks. */
const hashed = (filePath: string, text: string, size = 1024) => {
  const source = { type: 'file' as const, filePath };
  const data = Buffer.from(text);
  const out: (Buffer | string)[] = [];
  for (let i = 0; i < data.length; i += size) {
    const result = fileHookTransform(
      source,
      data.subarray(i, i + size),
      false,
      'utf8',
    );
    if (result !== null) {
      out.push(result);
    }
  }
  const last = fileHookTransform(source, null, true, 'utf8');
  if (last !== null) {
    out.push(last);
  }
  return out.map(String).join('');
};

const bumped = (text: string) =>
  text
    .replace(/(CURRENT_PROJECT_VERSION = )\d+/g, '$19999')
    .replace(/(MARKETING_VERSION = )[\d.]+/g, '$199.9.9')
    .replace(/(versionCode = )\d+\n/, '$19209999\n')
    .replace(/(versionName = )"[\d.]+"\n/, '$1"99.9.9"\n');

it.each(['ios/learnX.xcodeproj/project.pbxproj', 'android/app/build.gradle'])(
  'hashes %s the same after a version bump',
  filePath => {
    const text = readFileSync(join(__dirname, '../..', filePath), 'utf8');
    expect(bumped(text)).not.toBe(text);
    // Small chunks split the build number's lines.
    expect(hashed(filePath, bumped(text), 7)).toBe(hashed(filePath, text));
    expect(hashed(filePath, text)).not.toMatch(
      /CURRENT_PROJECT_VERSION = \d|MARKETING_VERSION = \d|versionCode = \d+\n|versionName = "/,
    );
  },
);

it('keeps the rest of those files', () => {
  expect(
    hashed(
      'android/app/build.gradle',
      'a\n        versionCode = 9204555\n        versionName = "19.0.0"\n            versionName = e2eVersion\n',
    ),
  ).toBe('a\n            versionName = e2eVersion\n');
});

it('passes other files through as they come', () => {
  const chunk = Buffer.from('CURRENT_PROJECT_VERSION = 1;\n');
  const source = { type: 'file' as const, filePath: 'ios/Podfile' };
  expect(fileHookTransform(source, chunk, false, 'utf8')).toBe(chunk);
  expect(fileHookTransform(source, null, true, 'utf8')).toBeNull();
  expect(
    fileHookTransform({ type: 'contents', id: 'x' }, 'text', true, 'utf8'),
  ).toBe('text');
});

it('escapes what a glob pattern reads as syntax', () => {
  const { escapeGlob } = config;
  expect(escapeGlob('ios/a b/c.swift')).toBe('ios/a b/c.swift');
  expect(escapeGlob('pkgs/@x__y@1.0.0.tgz')).toBe('pkgs/\\@x__y\\@1.0.0.tgz');
  expect(escapeGlob(String.raw`ios/[a]{b}(c)*?!+\d`)).toBe(
    String.raw`ios/\[a\]\{b\}\(c\)\*\?\!\+\\d`,
  );
});

describe('patches', () => {
  it.each([
    ['whatwg-fetch@3.6.20.patch', { name: 'whatwg-fetch', version: '3.6.20' }],
    ['@expo__ui@58.0.29.patch', { name: '@expo/ui', version: '58.0.29' }],
    [
      '@react-navigation__native-stack@7.21.1.patch',
      { name: '@react-navigation/native-stack', version: '7.21.1' },
    ],
    ['README.md', null],
    ['__tests__', null],
    ['no-version.patch', null],
  ])('reads the package a patch named %s is for', (fileName, expected) => {
    expect(parsePatchName(fileName)).toEqual(expected);
  });

  it.each([
    ['an ios folder', {}, ['ios/RNView.h']],
    ['an android folder', {}, ['android/src/main/AndroidManifest.xml']],
    ['an apple folder', {}, ['apple/Info.plist']],
    ['a podspec', {}, ['package.json', 'RNView.podspec']],
    ['an Expo module config', {}, ['expo-module.config.json']],
    ['a React Native config', {}, ['react-native.config.js']],
    ['a Swift package', {}, ['Package.swift']],
    ['a Gradle build', {}, ['build.gradle.kts']],
    ['native sources elsewhere', {}, ['src/native/view.cpp', 'lib/a.js']],
    ['codegen specs', { codegenConfig: { name: 'RNView' } }, ['src/a.ts']],
  ])('counts a package with %s as native', (_, packageJson, files) => {
    expect(hasNativeCode(packageJson, files)).toBe(true);
  });

  it('counts a package with only JS as not native', () => {
    expect(
      hasNativeCode({ main: 'lib/index.js' }, [
        'package.json',
        'lib/index.js',
        'lib/index.d.ts',
        'src/ios.tsx',
        'src/android/view.tsx',
        'README.md',
      ]),
    ).toBe(false);
  });

  describe('in a checkout', () => {
    let root: string;
    const write = (path: string, text = '') => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    };
    const patch = (fileName: string) => write(`patches/${fileName}`);
    const installed = (name: string, version: string, files: string[]) => {
      write(
        `node_modules/${name}/package.json`,
        JSON.stringify({ name, version }),
      );
      files.forEach(file => write(`node_modules/${name}/${file}`));
    };

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'fingerprint-'));
    });
    afterEach(() => {
      rmSync(root, { recursive: true, force: true });
    });

    it('leaves out only patches of installed JS-only packages', () => {
      write('patches/README.md');
      write('patches/__tests__/a.test.ts');
      patch('js@1.0.0.patch');
      patch('@scope__js@2.0.0.patch');
      patch('native@1.0.0.patch');
      patch('other-version@1.0.0.patch');
      patch('missing@1.0.0.patch');
      patch('broken@1.0.0.patch');
      installed('js', '1.0.0', ['lib/index.js']);
      // A dependency's native code isn't the package's own
      installed('@scope/js', '2.0.0', [
        'dist/index.js',
        'node_modules/dep/ios/View.swift',
      ]);
      installed('native', '1.0.0', ['lib/index.js', 'ios/View.swift']);
      // Another version is installed than the one patched
      installed('other-version', '2.0.0', ['lib/index.js']);
      write('node_modules/broken/package.json', '{');

      expect(listJsOnlyPatches(root).sort()).toEqual([
        '@scope__js@2.0.0.patch',
        'js@1.0.0.patch',
      ]);
    });
  });

  it("leaves this app's JS-only patches out of the fingerprint", () => {
    const ignored = config.ignorePaths ?? [];
    expect(ignored).toEqual(
      expect.arrayContaining([
        'patches/whatwg-fetch\\@3.6.20.patch',
        'patches/react-native-tab-view\\@4.3.6.patch',
      ]),
    );
    expect(ignored).not.toContain(
      'patches/react-native-screens\\@4.31.0.patch',
    );
    expect(listJsOnlyPatches()).not.toEqual(
      expect.arrayContaining(['react-native@0.89.1.patch']),
    );
  });
});
