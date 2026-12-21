#!/usr/bin/env node
// Checks that the over-the-air runtime version (app.json) changes when native
// code does. ota-fingerprint.json records the native fingerprint of each
// platform (`npx expo-updates fingerprint:generate`, configured in
// fingerprint.config.js) at the current runtime version:
// - native code changed and that runtime version has shipped (a v<version>
//   tag exists): an update published for it would reach builds whose native
//   code can't run it. Changed means different from the record in this tree
//   or, once the version has shipped, from the record at its tag, so a change
//   that rewrites the record can't pass. Set it to the app version of the release this goes in,
//   which is main's app version unless that has shipped too; then move main's
//   app version first (`pnpm bump minor`). The two move together (AGENTS.md,
//   "Over-the-air updates").
// - native code changed before that version shipped: no build has it yet, so
//   only the record changes.
// - runtime version changed with no native change: older builds would stop
//   getting updates for nothing. Put it back.
// - the runtime version isn't main's app version after it moved, or is ahead
//   of it: it's always the app version of a release.
// Record the new state with `pnpm ota:check --write`.
// `pnpm ota:check --publish` is the check to run before publishing an update:
// it also fails while the runtime version hasn't shipped. Until then native
// code may still change under that version, so an update published for it
// could reach test builds made before such a change.
// Fingerprints can differ between checkouts (untracked files a build or tool
// left in one), so CI's, from a clean checkout, are the ones to record: a
// failing check prints them.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '../..');
const recordPath = join(root, 'ota-fingerprint.json');

/** The files under a fingerprint source's debug info, with their hashes. */
const flatten = info =>
  info?.children
    ? info.children.flatMap(flatten)
    : info
      ? [`${info.path} ${info.hash}`]
      : [];

/** A platform's native fingerprint: its hash and each source's. */
const computeFingerprint = platform => {
  const { hash, sources } = JSON.parse(
    execFileSync(
      process.execPath,
      [
        '-e',
        // It sorts each folder's files with localeCompare, whose order
        // depends on the machine's ICU and locale (a folder hashed differently
        // on CI's Linux runners than on a Mac), so compare code points instead.
        `String.prototype.localeCompare = function (other) {
          const self = String(this);
          return self < other ? -1 : self > other ? 1 : 0;
        };
        require(require.resolve('expo-updates/bin/cli.js'));`,
        'expo-updates',
        'fingerprint:generate',
        '--platform',
        platform,
        '--debug',
      ],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ),
  );
  return {
    hash,
    // Each file's hash in a source, to tell what differs from the record.
    files: Object.fromEntries(
      sources.map(source => [
        `${source.type} ${source.filePath ?? source.id}`,
        flatten(source.debugInfo),
      ]),
    ),
    sources: Object.fromEntries(
      sources.map(source => [
        `${source.type} ${source.filePath ?? source.id}`,
        source.hash,
      ]),
    ),
  };
};

/** The sources that differ between two fingerprints. */
const listChangedSources = (recorded = {}, current = {}) =>
  [...new Set([...Object.keys(recorded), ...Object.keys(current)])].filter(
    key => recorded[key] !== current[key],
  );

/** Whether x.y.z version `a` is below `b`. */
const isBelow = (a, b) => {
  const [x, y] = [a, b].map(v => v.split('.').map(Number));
  const i = x.findIndex((part, index) => part !== y[index]);
  return i !== -1 && x[i] < y[i];
};

/** The platforms whose fingerprint differs, with the sources that do. */
const describeChanges = (from, to) =>
  ['ios', 'android']
    .filter(p => from[p] !== to[p])
    .map(
      p =>
        `${p}: ${listChangedSources(from.sources?.[p], to.sources?.[p]).join(', ') || 'see the fingerprint'}`,
    )
    .join('; ');

/**
 * What to tell the developer, or null when the record matches. `released`
 * says whether a version has shipped. `shippedRecord` gives the record at a
 * version's release tag, or null when it hasn't shipped. `appVersion` is
 * package.json's.
 * @param {(version: string) => any} shippedRecord
 */
export const checkRecord = (
  recorded,
  current,
  released,
  appVersion,
  shippedRecord,
) => {
  if (isBelow(appVersion, current.runtimeVersion)) {
    return `The app version ${appVersion} is behind the over-the-air runtime version ${current.runtimeVersion}, which is always the app version of a release: move the app version to ${current.runtimeVersion} (\`pnpm bump ${current.runtimeVersion}\`).`;
  }
  const record = `Record it in ota-fingerprint.json:\n${JSON.stringify(current, null, 2)}`;
  const describeNextRuntime = () =>
    appVersion !== current.runtimeVersion && !released(appVersion)
      ? `set runtimeVersion in app.json to ${appVersion}, the app version of the coming release`
      : `move the app version to the coming release's (\`pnpm bump minor\`, or patch or major), since ${appVersion} has shipped too, and set runtimeVersion in app.json to the same version`;
  // The builds out there have the native code recorded at the release tag,
  // whatever this tree's record says since.
  const shipped = shippedRecord(current.runtimeVersion);
  if (
    shipped?.runtimeVersion === current.runtimeVersion &&
    (shipped.ios !== current.ios || shipped.android !== current.android)
  ) {
    return `Native code changed (${describeChanges(shipped, current)}) since ${current.runtimeVersion} shipped (its v${current.runtimeVersion} tag records other fingerprints), but the over-the-air runtime version is still ${current.runtimeVersion}: ${describeNextRuntime()} ("Over-the-air updates" in AGENTS.md). ${record}`;
  }
  const nativeChanged =
    recorded.ios !== current.ios || recorded.android !== current.android;
  const runtimeChanged = recorded.runtimeVersion !== current.runtimeVersion;
  if (!nativeChanged && !runtimeChanged) {
    return null;
  }
  if (nativeChanged && !runtimeChanged) {
    const changes = describeChanges(recorded, current);
    if (!released(current.runtimeVersion)) {
      return `Native code changed (${changes}) before ${current.runtimeVersion} shipped, so the runtime version can stay. ${record}`;
    }
    return `Native code changed (${changes}) but the over-the-air runtime version is still ${current.runtimeVersion}, which has shipped: ${describeNextRuntime()} ("Over-the-air updates" in AGENTS.md). ${record}`;
  }
  if (runtimeChanged && !nativeChanged) {
    return `The over-the-air runtime version changed from ${recorded.runtimeVersion} to ${current.runtimeVersion} with no native change, so older builds would stop getting updates: put it back to ${recorded.runtimeVersion}.`;
  }
  if (current.runtimeVersion !== appVersion) {
    return `The over-the-air runtime version moved to ${current.runtimeVersion}, but the app version is ${appVersion}: they move together, so set both to the coming release's version ("Over-the-air updates" in AGENTS.md).`;
  }
  if (released(current.runtimeVersion)) {
    return `The over-the-air runtime version moved to ${current.runtimeVersion}, which has already shipped with other native code: move the app version to the coming release's (\`pnpm bump minor\`, or patch or major) and set runtimeVersion to the same version ("Over-the-air updates" in AGENTS.md).`;
  }
  return `Native code and the runtime version changed. ${record}`;
};

/**
 * Why no update may be published for `runtimeVersion` yet, or null when one
 * may. `released` says whether a version has shipped.
 * @param {(version: string) => boolean} released
 */
export const checkPublish = (runtimeVersion, released) =>
  released(runtimeVersion)
    ? null
    : `Runtime version ${runtimeVersion} hasn't shipped (no v${runtimeVersion} tag on origin), so native code can still change under it and an update published now could reach test builds with older native code. Publish from the commit of a shipped runtime version, or after ${runtimeVersion} ships.`;

const git = (cwd, args) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });

/** Whether `version` has a release tag on origin. */
const isReleased = version =>
  git(root, [
    'ls-remote',
    '--tags',
    'origin',
    `refs/tags/v${version}`,
  ]).trim() !== '';

/**
 * The ota-fingerprint.json at `version`'s release tag, or null when the
 * version hasn't shipped. Read from the local tag when the checkout has it,
 * otherwise fetched from origin (only that commit in a shallow checkout, as
 * CI's is). An empty object when the tag has no record.
 */
export const recordAtTag = (cwd, version) => {
  const tag = `refs/tags/v${version}`;
  let commit;
  try {
    commit = git(cwd, [
      'rev-parse',
      '--verify',
      '--quiet',
      `${tag}^{commit}`,
    ]).trim();
  } catch {
    if (git(cwd, ['ls-remote', '--tags', 'origin', tag]).trim() === '') {
      return null;
    }
    const shallow =
      git(cwd, ['rev-parse', '--is-shallow-repository']).trim() === 'true';
    git(cwd, [
      'fetch',
      '--quiet',
      '--no-tags',
      ...(shallow ? ['--depth=1'] : []),
      'origin',
      tag,
    ]);
    commit = git(cwd, ['rev-parse', 'FETCH_HEAD']).trim();
  }
  try {
    return JSON.parse(git(cwd, ['show', `${commit}:ota-fingerprint.json`]));
  } catch {
    return {};
  }
};

const main = () => {
  const { runtimeVersion } = JSON.parse(
    readFileSync(join(root, 'app.json'), 'utf8'),
  );
  const { version: appVersion } = JSON.parse(
    readFileSync(join(root, 'package.json'), 'utf8'),
  );
  const ios = computeFingerprint('ios');
  const android = computeFingerprint('android');
  const current = {
    runtimeVersion,
    ios: ios.hash,
    android: android.hash,
    // Which source changed, for the message.
    sources: { ios: ios.sources, android: android.sources },
  };
  if (process.argv.includes('--write')) {
    writeFileSync(recordPath, `${JSON.stringify(current, null, 2)}\n`);
    console.log(`Wrote ${recordPath}`);
    return;
  }
  const recorded = JSON.parse(readFileSync(recordPath, 'utf8'));
  const message = checkRecord(
    recorded,
    current,
    isReleased,
    appVersion,
    version => recordAtTag(root, version),
  );
  if (message) {
    console.error(message);
    const prints = { ios, android };
    for (const platform of /** @type {const} */ (['ios', 'android'])) {
      for (const key of listChangedSources(
        recorded.sources?.[platform],
        current.sources[platform],
      )) {
        console.error(
          `\n${platform} ${key}:\n${(prints[platform].files[key] ?? []).join('\n')}`,
        );
      }
    }
    process.exit(1);
  }
  if (process.argv.includes('--publish')) {
    const block = checkPublish(runtimeVersion, isReleased);
    if (block) {
      console.error(block);
      process.exit(1);
    }
  }
  console.log(
    `Native code unchanged since runtime version ${runtimeVersion} (ios ${current.ios.slice(0, 8)}, android ${current.android.slice(0, 8)})`,
  );
};

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
