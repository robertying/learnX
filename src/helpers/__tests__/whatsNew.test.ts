import { Platform } from 'react-native';
import DeviceInfo from 'constants/DeviceInfo';
import {
  getApplicableHighlights,
  formatVersion,
  findWhatsNew,
  maxHighlights,
  type Release,
  releases,
  getWhatsNewContext,
  findWhatsNewSince,
} from 'helpers/whatsNew';
import packageJson from '../../../package.json';
import en from 'assets/translations/en';

const list: Release[] = [
  {
    version: '20.0.0',
    highlights: [
      { icon: 'afternoon', title: 'welcomeTitle', body: 'welcomeTitle' },
      {
        icon: 'widgets',
        title: 'welcomeTitle',
        body: 'welcomeTitle',
        minNative: '20.0.0',
      },
    ],
  },
  {
    version: '19.1.0',
    highlights: [
      {
        icon: 'search',
        title: 'welcomeTitle',
        body: 'welcomeTitle',
        minNative: '19.1.0',
        platforms: ['ios', 'mac'],
      },
    ],
  },
  {
    version: '19.0.0',
    highlights: [
      { icon: 'afternoon', title: 'welcomeTitle', body: 'welcomeTitle' },
    ],
  },
];

const ios = (version: string, nativeVersion = version) => ({
  version,
  nativeVersion,
  platform: 'ios' as const,
});

describe('findWhatsNewSince', () => {
  it('shows the release an update brings', () => {
    expect(findWhatsNewSince('18.0.3', ios('19.0.0'), list)?.version).toBe(
      '19.0.0',
    );
  });

  it('shows nothing for a bug-fix release with no highlights', () => {
    expect(findWhatsNewSince('19.0.0', ios('19.0.1'), list)).toBeNull();
  });

  it('shows a release missed before a bug fix', () => {
    expect(findWhatsNewSince('18.0.3', ios('19.0.1'), list)?.version).toBe(
      '19.0.0',
    );
  });

  it('shows only the newest release when several were skipped', () => {
    expect(findWhatsNewSince('18.0.3', ios('20.0.0'), list)?.version).toBe(
      '20.0.0',
    );
  });

  it('shows nothing again once seen, or after a rollback', () => {
    expect(findWhatsNewSince('20.0.0', ios('20.0.0'), list)).toBeNull();
    expect(findWhatsNewSince('20.0.0', ios('19.1.0'), list)).toBeNull();
  });

  it('shows an over-the-air release, leaving out what needs a newer app', () => {
    const shown = findWhatsNewSince('19.1.0', ios('20.0.0', '19.1.0'), list);
    expect(shown?.version).toBe('20.0.0');
    expect(shown?.highlights.map(h => h.icon)).toEqual(['afternoon']);
  });

  it('falls back to an older release when none of a newer one applies', () => {
    // 19.1's only row is for Apple platforms.
    expect(
      findWhatsNewSince(
        '18.0.0',
        { version: '19.1.0', nativeVersion: '19.1.0', platform: 'android' },
        list,
      )?.version,
    ).toBe('19.0.0');
  });

  it('shows a new install the current release', () => {
    expect(findWhatsNewSince(null, ios('19.0.0'), list)?.version).toBe(
      '19.0.0',
    );
  });
});

describe('getApplicableHighlights', () => {
  it('needs the native version when a row names one', () => {
    expect(
      getApplicableHighlights(list[0], {
        nativeVersion: null,
        platform: 'android',
      }),
    ).toHaveLength(1);
    expect(
      getApplicableHighlights(list[0], {
        nativeVersion: '20.0',
        platform: 'mac',
      }),
    ).toHaveLength(2);
  });
});

describe('platforms', () => {
  it('leaves out rows for other platforms', () => {
    const android = { nativeVersion: '19.1.0', platform: 'android' as const };
    expect(getApplicableHighlights(list[1], android)).toEqual([]);
    expect(
      getApplicableHighlights(list[1], { ...android, platform: 'mac' }),
    ).toHaveLength(1);
    // So Android falls back to the release before.
    expect(
      findWhatsNewSince('18.0.0', { version: '19.1.0', ...android }, list)
        ?.version,
    ).toBe('19.0.0');
  });

  it('gives each platform only the 19 highlights it has', () => {
    const titles = (platform: 'ios' | 'mac' | 'android' | 'electron') =>
      getApplicableHighlights(
        releases.find(r => r.version === '19.0.0')!,
        {
          nativeVersion: '19.0.0',
          platform,
        },
      ).map(h => h.title);
    expect(titles('ios')).toEqual([
      'whatsNew19TodayTitle',
      'whatsNew19WidgetsTitle',
      'whatsNew19NotificationsTitle',
      'whatsNew19SpotlightTitle',
      'whatsNew19ElectronTitle',
    ]);
    // The Mac has no widgets, a design row of its own, and as a desktop app
    // already, no pointer to the other desktop apps.
    expect(titles('mac')).toEqual([
      'whatsNew19TodayTitle',
      'whatsNew19NotificationsTitle',
      'whatsNew19SpotlightTitle',
      'whatsNew19DesignTitle',
    ]);
    // Android has no Spotlight or Siri.
    expect(titles('android')).toEqual([
      'whatsNew19TodayTitle',
      'whatsNew19WidgetsTitle',
      'whatsNew19NotificationsTitle',
      'whatsNew19DesignTitle',
      'whatsNew19ElectronTitle',
    ]);
    // The Electron app has no widgets, Spotlight or Android design, and
    // doesn't announce itself.
    expect(titles('electron')).toEqual([
      'whatsNew19TodayTitle',
      'whatsNew19NotificationsTitle',
    ]);
  });

  it('describes this install', () => {
    expect(getWhatsNewContext()).toMatchObject({
      version: packageJson.version,
      platform: 'ios',
    });
    const isMac = jest.spyOn(DeviceInfo, 'isMac').mockReturnValue(true);
    expect(getWhatsNewContext().platform).toBe('mac');
    isMac.mockRestore();
    jest.replaceProperty(Platform, 'OS', 'android');
    expect(getWhatsNewContext().platform).toBe('android');
  });

  it('describes the Electron app as itself, not as Android', () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    expect(getWhatsNewContext().platform).toBe('electron');
  });
});

describe('versions', () => {
  it('reads short and unreadable versions', () => {
    // "20.0" is 20.0.0
    expect(findWhatsNewSince('19.1', ios('20.0'), list)?.version).toBe(
      '20.0.0',
    );
    // An unreadable native version has none of the native rows.
    expect(
      getApplicableHighlights(list[0], {
        nativeVersion: 'beta',
        platform: 'ios',
      }),
    ).toHaveLength(1);
    // An unreadable seen version counts as never seen.
    expect(findWhatsNewSince('unknown', ios('19.0.0'), list)?.version).toBe(
      '19.0.0',
    );
  });
});

describe('findWhatsNew', () => {
  it('finds the newest release up to the running version', () => {
    expect(findWhatsNew(ios('19.5.0'), null, list)?.version).toBe('19.1.0');
    expect(findWhatsNew(ios('18.0.0'), null, list)).toBeNull();
  });
});

describe('formatVersion', () => {
  it('drops zeros at the end', () => {
    expect(formatVersion('19.0.0')).toBe('19');
    expect(formatVersion('19.1.0')).toBe('19.1');
    expect(formatVersion('19.1.2')).toBe('19.1.2');
  });

  it('reads a short version as its missing parts zero', () => {
    expect(formatVersion('19')).toBe('19');
    expect(formatVersion('19.2')).toBe('19.2');
  });
});

describe('findWhatsNewSince the shipped releases', () => {
  it('picks from the releases the app ships with', () => {
    const context = {
      version: releases[0].version,
      nativeVersion: releases[0].version,
      platform: 'ios' as const,
    };
    expect(findWhatsNewSince(null, context)).toEqual(
      findWhatsNew(context, null, releases),
    );
  });
});

describe('releases', () => {
  it('lists newest first, with translated rows', () => {
    const versions = releases.map(release => release.version);
    expect([...versions].sort().reverse()).toEqual(versions);
    for (const release of releases) {
      const { highlights } = release;
      expect(highlights.length).toBeGreaterThan(0);
      for (const platform of ['ios', 'mac', 'android', 'electron'] as const) {
        const shown = getApplicableHighlights(release, {
          nativeVersion: release.version,
          platform,
        });
        expect(shown.length).toBeLessThanOrEqual(maxHighlights);
      }
      for (const { title, body } of highlights) {
        expect(en[title]).toBeTruthy();
        expect(en[body]).toBeTruthy();
      }
    }
  });
});
