// Flows that open mock items by their learnx:// links: 11-links.yaml (and the
// Mac app's LinksUITests and the iOS app's LinkOpeningUITests), and
// 12-notification-actions.yaml and 13-notification-taps.yaml (and the iOS
// app's NotificationTapsUITests), whose launches post notifications about mock
// items by id. Keep them pointing at items the mock account has.
import { mockAssignments, mockFiles, mockNotices } from 'data/mock';
import { getUrlTarget } from 'helpers/openTarget';
import { readFileSync } from 'node:fs';

const items = {
  notice: mockNotices,
  assignment: mockAssignments,
  file: mockFiles,
};

const links = (path: string) =>
  (readFileSync(path, 'utf8').match(/LINK: '(learnx:\/\/[^']+)'/g) ?? []).map(
    link => link.slice("LINK: '".length, -1),
  );

const expectMockItem = (link: string) => {
  const { type, id } = getUrlTarget(link) ?? {};
  // Today has no id; an unknown type has no items.
  const known =
    type === 'today'
      ? [undefined]
      : (items[type as keyof typeof items] ?? []).map(item => item.id);
  expect(known).toContain(id);
};

it('11-links.yaml opens each kind of item and Today', () => {
  const found = links('.maestro/11-links.yaml');
  expect(found.map(link => getUrlTarget(link)?.type)).toEqual([
    'notice',
    'assignment',
    'file',
    'today',
  ]);
  found.forEach(expectMockItem);
});

it.each([
  '.maestro/12-notification-actions.yaml',
  '.maestro/13-notification-taps.yaml',
  'ios/learnXUITests/iOS/NotificationTapsUITests.swift',
])('%s posts notifications about mock items', file => {
  const specs = (
    readFileSync(file, 'utf8').match(
      /(?:NOTIFICATION: '|")(?:notice|assignment|file|reminder):[^'"]+['"]/g,
    ) ?? []
  ).map(match => match.replace(/^(?:NOTIFICATION: ')?['"]?/, '').slice(0, -1));
  expect(specs.length).toBeGreaterThan(0);
  for (const spec of specs) {
    const [kind, list] = spec.split(':');
    const type = kind === 'reminder' ? 'assignment' : kind;
    const known = (items[type as keyof typeof items] ?? []).map(i => i.id);
    for (const id of list.split(',')) {
      expect(known).toContain(id);
    }
  }
});

it.each(['Mac/LinksUITests.swift', 'iOS/LinkOpeningUITests.swift'])(
  'ios/learnXUITests/%s opens each kind of item and Today',
  file => {
    const found = (
      readFileSync(`ios/learnXUITests/${file}`, 'utf8').match(
        /"learnx:\/\/[^"]+"/g,
      ) ?? []
    ).map(link => link.slice(1, -1));
    expect(found.map(link => getUrlTarget(link)?.type)).toEqual(
      file.startsWith('iOS')
        ? ['notice', 'assignment', 'file', 'today', 'assignment']
        : ['notice', 'assignment', 'file', 'today'],
    );
    found.forEach(expectMockItem);
  },
);
