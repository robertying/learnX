// The native strings are Simplified Chinese only. Traditional Chinese locales
// (Hong Kong, Taiwan, Macau) don't fall back to Simplified on iOS or Android,
// so each catalog and resource folder repeats the Simplified strings for them,
// as the JS side (helpers/i18n) also shows Simplified there.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TYPED_CJK_SPACE } from '../../src/helpers/cjk';

const root = join(__dirname, '../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const list = (path: string) => readdirSync(join(root, path)).sort();

const CATALOGS = [
  'ios/learnX/InfoPlist.xcstrings',
  'ios/learnX/Localizable.xcstrings',
  'ios/learnX/AppShortcuts.xcstrings',
  'ios/ExpoWidgetsTarget/Localizable.xcstrings',
];

type Catalog = {
  strings: Record<
    string,
    { shouldTranslate?: boolean; localizations?: Record<string, unknown> }
  >;
};

// A string added in English only shows in English to everyone: Xcode and
// Android build it without a warning.
it.each(CATALOGS)('%s has every string in Chinese', file => {
  const catalog: Catalog = JSON.parse(read(file));
  const untranslated = Object.entries(catalog.strings)
    .filter(([, { shouldTranslate = true }]) => shouldTranslate)
    .filter(([, { localizations = {} }]) => !localizations['zh-Hans'])
    .map(([key]) => key);
  expect(untranslated).toEqual([]);
});

it.each(CATALOGS)('%s gives zh-Hant the zh-Hans strings', file => {
  const catalog: Catalog = JSON.parse(read(file));
  for (const [key, { localizations = {} }] of Object.entries(catalog.strings)) {
    expect([key, localizations['zh-Hant']]).toEqual([
      key,
      localizations['zh-Hans'],
    ]);
  }
});

// The app's resources and each local module's.
const ANDROID_RES = [
  'android/app/src/main/res',
  ...list('modules')
    .map(module => `modules/${module}/android/src/main/res`)
    .filter(res => existsSync(join(root, res, 'values-zh'))),
];

it.each(ANDROID_RES)('%s repeats values-zh in values-b+zh+Hant', res => {
  const simplified = list(`${res}/values-zh`);
  expect(list(`${res}/values-b+zh+Hant`)).toEqual(simplified);
  for (const file of simplified) {
    expect(read(`${res}/values-b+zh+Hant/${file}`)).toBe(
      read(`${res}/values-zh/${file}`),
    );
  }
});

it.each(ANDROID_RES)('%s has every string in Chinese', res => {
  const names = (folder: string, pattern: RegExp) =>
    list(`${res}/${folder}`)
      .flatMap(file => [...read(`${res}/${folder}/${file}`).matchAll(pattern)])
      .map(([, name]) => name)
      .sort();
  const translatable = names(
    'values',
    /<(?:string|plurals) name="([^"]+)"(?![^>]*translatable="false")/g,
  );
  expect(translatable.length).toBeGreaterThan(0);
  expect(names('values-zh', /<(?:string|plurals) name="([^"]+)"/g)).toEqual(
    translatable,
  );
});

// Android draws no gap between Chinese and Latin letters or digits: a string
// has the one `helpers/cjk` adds in the app, or none, never a typed space.
it.each(ANDROID_RES)('%s types no space between Chinese and Latin', res => {
  const values = list(`${res}/values-zh`).flatMap(file =>
    [
      ...read(`${res}/values-zh/${file}`).matchAll(/<string[^>]*>([^<]*)</g),
    ].map(([, value]) => value),
  );
  expect(values.length).toBeGreaterThan(0);
  expect(values.filter(value => TYPED_CJK_SPACE.test(value))).toEqual([]);
});

// iOS draws its own gap between Chinese and Latin letters or digits, so a
// typed space there shows as too wide a gap (src/helpers/cjk).
it.each(CATALOGS)('%s types no space between Chinese and Latin', file => {
  const values = [...read(file).matchAll(/"value" : "((?:[^"\\]|\\.)*)"/g)].map(
    ([, value]) => value,
  );
  expect(values.filter(value => TYPED_CJK_SPACE.test(value))).toEqual([]);
});
