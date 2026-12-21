import { nativeApplicationVersion } from 'expo-application';
import semverGt from 'semver/functions/gt';
import semverLte from 'semver/functions/lte';
import semverValid from 'semver/functions/valid';
import DeviceInfo from 'constants/DeviceInfo';
import Urls from 'constants/Urls';
import type { TextKey } from 'helpers/i18n';
import type { SystemIconName } from 'helpers/systemIcons';
import { isApple, isElectron } from 'helpers/platform';

/** The app's builds: iOS and iPadOS, the Mac, Android and the Electron app. */
export type WhatsNewPlatform = 'ios' | 'mac' | 'android' | 'electron';

/** One row of a release's What's New. */
export interface Highlight {
  icon: SystemIconName;
  title: TextKey;
  body: TextKey;
  /** A web page linked under the body, such as where to download an app. */
  link?: string;
  /**
   * The native app version this needs (a widget, an App Intent, a native
   * module). Left out when an over-the-air update to the JS can deliver it.
   */
  minNative?: string;
  /** Only shown on these; all of them when left out. iPadOS counts as `ios`. */
  platforms?: WhatsNewPlatform[];
}

export interface Release {
  /** The JS version (`package.json`) that brings these. */
  version: string;
  /**
   * The biggest changes, at most `maxHighlights` on each platform; the rest
   * go in the changelog.
   */
  highlights: Highlight[];
}

/**
 * The most rows a What's New lists on one platform, as in Apple's own sheets,
 * so it stays short enough to read at a glance.
 */
export const maxHighlights = 5;

/**
 * Hand-written highlights of feature releases, newest first. A release with
 * no entry here (a bug fix) shows no What's New.
 * Over-the-air updates change `package.json`'s version too, so an entry for
 * one shows on the first launch of its JS.
 */
export const releases: Release[] = [
  {
    version: '19.0.0',
    highlights: [
      {
        icon: 'afternoon',
        title: 'whatsNew19TodayTitle',
        body: 'whatsNew19TodayBody',
      },
      {
        icon: 'widgets',
        title: 'whatsNew19WidgetsTitle',
        body: 'whatsNew19WidgetsBody',
        minNative: '19.0.0',
        platforms: ['ios', 'android'],
      },
      {
        icon: 'notifications',
        title: 'whatsNew19NotificationsTitle',
        body: 'whatsNew19NotificationsBody',
        minNative: '19.0.0',
      },
      {
        icon: 'search',
        title: 'whatsNew19SpotlightTitle',
        body: 'whatsNew19SpotlightBody',
        minNative: '19.0.0',
        platforms: ['ios', 'mac'],
      },
      {
        // The Mac has no widgets, so it has room for its own design row.
        icon: 'design',
        title: 'whatsNew19DesignTitle',
        body: 'whatsNew19DesignMacBody',
        minNative: '19.0.0',
        platforms: ['mac'],
      },
      {
        icon: 'design',
        title: 'whatsNew19DesignTitle',
        body: 'whatsNew19DesignBody',
        minNative: '19.0.0',
        platforms: ['android'],
      },
      {
        // For phones and tablets only: the Mac and the desktop app are
        // desktop apps already.
        icon: 'desktop',
        title: 'whatsNew19ElectronTitle',
        body: 'whatsNew19ElectronBody',
        // The website lists the downloads.
        link: Urls.website,
        platforms: ['ios', 'android'],
      },
    ],
  },
];

export interface WhatsNewContext {
  /** The running JS version. */
  version: string;
  /** The installed app's own version, which over-the-air updates don't change. */
  nativeVersion: string | null;
  platform: WhatsNewPlatform;
}

export interface WhatsNew {
  version: string;
  highlights: Highlight[];
}

/** A version that semver can compare ("19.0" counts as "19.0.0"). */
const normalize = (version: string) =>
  semverValid(version) ?? semverValid(`${version}.0`) ?? '0.0.0';

/** The highlights of `release` that this install has. */
export const getApplicableHighlights = (
  release: Release,
  { nativeVersion, platform }: Omit<WhatsNewContext, 'version'>,
) =>
  release.highlights.filter(
    ({ minNative, platforms }) =>
      (!platforms || platforms.includes(platform)) &&
      (!minNative ||
        (nativeVersion !== null &&
          semverLte(normalize(minNative), normalize(nativeVersion)))),
  );

/**
 * The newest release up to the running version whose highlights this install
 * has, newer than `after` when given.
 */
export const findWhatsNew = (
  context: WhatsNewContext,
  after: string | null = null,
  list: Release[] = releases,
): WhatsNew | null => {
  const current = normalize(context.version);
  for (const release of list) {
    const version = normalize(release.version);
    if (semverGt(version, current)) {
      continue;
    }
    if (after && !semverGt(version, normalize(after))) {
      return null;
    }
    const highlights = getApplicableHighlights(release, context);
    if (highlights.length > 0) {
      return { version: release.version, highlights };
    }
  }
  return null;
};

/**
 * What's New to show on this launch: the newest release since the one last
 * seen, with what this install has of it. Skipping from 18 to 20 shows 20's
 * only; rolling back never shows an older one again, since `seen` only moves
 * forward (`setWhatsNewSeen`).
 */
export const findWhatsNewSince = (
  seen: string | null,
  context: WhatsNewContext,
  list: Release[] = releases,
): WhatsNew | null => {
  if (seen && !semverGt(normalize(context.version), normalize(seen))) {
    return null;
  }
  return findWhatsNew(context, seen, list);
};

/** This install's version and platform. */
export const getWhatsNewContext = (): WhatsNewContext => ({
  version: DeviceInfo.appVersion(),
  nativeVersion: nativeApplicationVersion,
  platform: isElectron()
    ? 'electron'
    : DeviceInfo.isMac()
      ? 'mac'
      : isApple()
        ? 'ios'
        : 'android',
});

/** The title's version: "19" for 19.0.0, "19.1" for 19.1.0, else as is. */
export const formatVersion = (version: string) => {
  const [major, minor = '0', patch = '0'] = version.split('.');
  if (patch !== '0') {
    return version;
  }
  return minor === '0' ? major : `${major}.${minor}`;
};
