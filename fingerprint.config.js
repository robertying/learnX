// What counts as native code for the over-the-air runtime version check
// (scripts/checks/check-ota-runtime.mjs, `npx expo-updates fingerprint:generate`):
// Expo's "balanced" preset, minus what can't make an older build's native
// code unable to run new JS. app.json only holds the update settings in this
// bare app, the package.json scripts and .gitignore don't reach the app, and
// Expo.plist's update settings are written by every build anyway.

const { execFileSync } = require('child_process');
const { readdirSync, readFileSync } = require('fs');
const path = require('path');

// The app version and the committed build number don't make a build's native
// code any different to the JS it runs, so these lines of the files that hold
// them don't count: a release that changes only JS keeps the runtime version,
// which is set in app.json, not taken from the app's version.
const versionLines = {
  'ios/learnX.xcodeproj/project.pbxproj':
    /^\s*(?:CURRENT_PROJECT_VERSION = \d+|MARKETING_VERSION = [\d.]+);\n/gm,
  'android/app/build.gradle':
    /^\s*(?:versionCode = \d+|versionName = "[\d.]+")\n/gm,
};

// Files come in chunks, so the files above are held until their end.
const held = new Map();

/** @type {import('@expo/fingerprint').FileHookTransformFunction} */
const fileHookTransform = (source, chunk, isEndOfFile, encoding) => {
  const pattern = source.type === 'file' && versionLines[source.filePath];
  if (!pattern) {
    return chunk;
  }
  const { filePath } = source;
  const chunks = held.get(filePath) ?? [];
  if (chunk !== null) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
  }
  if (!isEndOfFile) {
    held.set(filePath, chunks);
    return null;
  }
  held.delete(filePath);
  return Buffer.concat(chunks).toString('utf8').replace(pattern, '');
};

/** A path as a glob pattern that matches only it. */
const escapeGlob = file => file.replace(/[\\[\]{}()*?!+@]/g, '\\$&');

/**
 * Git-ignored files in the native folders: what Xcode, Android Studio, a build
 * or Finder leave in a checkout (xcuserdata, .idea, Pods, build outputs,
 * .DS_Store), which CI's clean checkout doesn't have, so a local check
 * matches CI's. Native packages under node_modules (also git-ignored) still
 * count.
 */
const listGitIgnored = () => {
  let listed;
  try {
    listed = execFileSync(
      'git',
      [
        'ls-files',
        '--others',
        '--ignored',
        '--exclude-standard',
        '--directory',
        '-z',
        '--',
        'ios',
        'android',
        'modules',
      ],
      { cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
  } catch {
    // Not a Git checkout
    return [];
  }
  return (
    listed
      .split('\0')
      .filter(Boolean)
      // As glob patterns, matching a folder's files
      .map(escapeGlob)
      .map(file => (file.endsWith('/') ? `${file}**/*` : file))
  );
};

// What makes a package native: a build file or a module config at its root
// that autolinking or a build picks up, or a native source file anywhere in it.
const nativeRootFiles = new Set([
  'Package.swift',
  'build.gradle',
  'build.gradle.kts',
  'expo-module.config.json',
  'react-native.config.js',
]);
const nativeFile =
  /\.(?:podspec|swift|mm?|h|hpp|c|cc|cpp|java|kt|kts|gradle|xcconfig)$/;

/**
 * Whether a package holds native code, from its package.json and its files
 * (paths relative to the package, without its node_modules). A package with
 * codegen specs is native even if only its JS is shipped here: the build
 * generates native code from them.
 */
const hasNativeCode = (packageJson, files) =>
  packageJson.codegenConfig !== undefined ||
  files.some(
    file =>
      nativeRootFiles.has(file) ||
      /^(?:ios|android|apple|macos)\//.test(file) ||
      nativeFile.test(file),
  );

/**
 * The package and version a pnpm patch file is for, from the name
 * `pnpm patch-commit` gives it (`@expo__ui@58.0.29.patch`).
 */
const parsePatchName = fileName => {
  const match = /^(.+)@([^@/]+)\.patch$/.exec(fileName);
  return match && { name: match[1].replace('__', '/'), version: match[2] };
};

/** A folder's files, relative to it, leaving out node_modules. */
const listFiles = (dir, prefix = '') =>
  readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory()
      ? entry.name === 'node_modules'
        ? []
        : listFiles(path.join(dir, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`],
  );

/**
 * Patches of packages with no native code: they only change JS, which an
 * update ships, so they don't make a build's native code any different. A
 * patch whose package isn't installed at the version it patches still counts.
 */
const listJsOnlyPatches = (root = __dirname) =>
  readdirSync(path.join(root, 'patches')).filter(fileName => {
    const patched = parsePatchName(fileName);
    if (!patched) {
      return false;
    }
    const dir = path.join(root, 'node_modules', patched.name);
    let packageJson;
    try {
      packageJson = JSON.parse(
        readFileSync(path.join(dir, 'package.json'), 'utf8'),
      );
    } catch {
      return false;
    }
    return (
      packageJson.version === patched.version &&
      !hasNativeCode(packageJson, listFiles(dir))
    );
  });

/** @type {import('@expo/fingerprint').Config} */
module.exports = {
  fileHookTransform,
  // The persisted stores' versions count as native: a store without a
  // `migrate` that finds a newer version than its code knows starts from its
  // defaults, and expo-updates can go back to an older bundle (a rollback, or
  // after an update that crashed at launch). Bumping one so needs a new
  // runtime version, and no bundle of the same build reads the newer shape.
  extraSources: [
    {
      type: 'file',
      filePath: 'src/data/storeVersions.json',
      reasons: ['persistedStoreVersions'],
    },
  ],
  sourceSkips: [
    'PackageJsonAndroidAndIosScriptsIfNotContainRun',
    'EasJson',
    'Easignore',
    'AutolinkingConfigPaths',
    'ExpoConfigAll',
    'PackageJsonScriptsAll',
    'GitIgnore',
  ],
  ignorePaths: [
    'ios/learnX/Expo.plist',
    // Native tests don't ship, nor do the patches' notes and tests.
    'patches/README.md',
    'patches/__tests__/**/*',
    'ios/learnXTests/**/*',
    'ios/learnXUITests/**/*',
    'modules/*/ios/Tests/**/*',
    'modules/*/android/src/test/**/*',
    'android/app/src/test/**/*',
    'android/patch-tests/**/*',
    ...listJsOnlyPatches().map(fileName => escapeGlob(`patches/${fileName}`)),
    ...listGitIgnored(),
  ],
};

// For the tests
Object.assign(module.exports, {
  escapeGlob,
  hasNativeCode,
  listJsOnlyPatches,
  parsePatchName,
});
