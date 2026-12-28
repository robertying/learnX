// Prints the Maestro env values (`KEY=value` lines) that the flows in
// .maestro/ match text with, read from the app's own sources so the flows
// follow every translation or mock data edit:
//
// - `T_<key>`: the translation `<key>` in English and Chinese, as a regex
//   alternation (`T_search` = `Search|搜索`), with the English also in
//   sentence case where Android and the Electron app write it so
//   (`T_logout` = `Log out|Log Out|退出登录`). Only keys the flows, the
//   Electron app's Playwright tests (electron/e2e) and the Mac app's UI tests
//   (ios/learnXUITests/Mac) use are printed.
// - `MOCK_*`: mock items (`data/mock.ts`, `data/mockEnglish.ts`) the flows
//   open, as an alternation of their English and Chinese texts. A flow matches
//   one inside a card's label as `'.*(${MOCK_NOTICE}).*'`.
// - `STORE_SEARCH_TERM`: what the store screenshots (.maestro/store/) search
//   for, in the shots' language (below).
//
// scripts/e2e/e2e.sh passes each line to Maestro with -e, scripts/e2e/e2e-mac.sh to
// the Mac app's UI tests as an environment variable. Node strips the types.
import { readdirSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const src = join(root, 'src');
const srcDirs = new Set(readdirSync(src));

// The app's imports name TypeScript files without the extension, and from
// src/ without a path (`data/mock`).
registerHooks({
  resolve(specifier, context, nextResolve) {
    const fromSrc = srcDirs.has(specifier.split('/')[0]);
    const path = fromSrc ? pathToFileURL(join(src, specifier)).href : specifier;
    if (fromSrc || (specifier.startsWith('.') && !/\.\w+$/.test(specifier))) {
      return nextResolve(`${path}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const { default: en } = await import('../../src/assets/translations/en.ts');
const { default: zh } = await import('../../src/assets/translations/zh.ts');
const zhMock = await import('../../src/data/mock.ts');
const { mockInEnglish } = await import('../../src/data/mockEnglish.ts');
const { toSentenceCase } = await import('../../src/helpers/sentenceCase.ts');
const { toEditorText } = await import('../../src/helpers/text.ts');
const enMock = mockInEnglish();

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const matchEither = (english, chinese) =>
  `${escape(english)}|${escape(chinese)}`;

const findItem = (list, id) => {
  const found = list.find(i => i.id === id);
  if (!found) {
    throw new Error(`No mock item ${id}`);
  }
  return found;
};
const matchBoth = (listName, id, field = i => i.title) =>
  matchEither(
    field(findItem(enMock[listName], id)),
    field(findItem(zhMock[listName], id)),
  );

// Notice 1 (read, Quantum and Statistical Physics), which flows open, favorite
// and archive.
const notice = findItem(zhMock.mockNotices, zhMock.getNoticeId(1));
const course = findItem(zhMock.mockCourses, notice.courseId);
// Assignment 1 (due tomorrow, with an attachment) and file 2, the newest file
// with a Chinese title (file 1 belongs to the English-taught course).
const assignment = zhMock.getAssignmentId(1);
const file = zhMock.getFileId(2);
// Assignment 6, submitted with an answer and an attachment and still open, so
// both can be changed.
const submittedAssignment = zhMock.getAssignmentId(6);
// The Electron app's file tests (electron/e2e): file 3, a PNG it previews as
// a picture, and file 1, a PPTX it can't preview.
const imageFile = zhMock.getFileId(3);
const otherFile = zhMock.getFileId(1);
// Search: SEARCH_TERM is ASCII (Maestro can't type CJK on Android) and finds
// notice 15 and assignment 13 in both languages.
const searchTerm = 'AutoCAD';
const searchNotice = zhMock.getNoticeId(15);
const searchAssignment = zhMock.getAssignmentId(13);

// The store screenshots (.maestro/store/): notice 3 and assignment 7 (both
// "Project 1", with an attachment and a future deadline), file 2 (a PDF) and
// notice 3's course, which split views open while notice 5 and notice 1's
// course show their swipe actions.
const storeNotice = findItem(zhMock.mockNotices, zhMock.getNoticeId(3));
const storeCourse = findItem(zhMock.mockCourses, storeNotice.courseId);
const storeAssignment = zhMock.getAssignmentId(7);
const storeFile = zhMock.getFileId(2);
const storeSwipeNotice = zhMock.getNoticeId(5);
const matchCourseName = c =>
  matchEither(c.englishName || c.name, c.chineseName || c.name);

const mock = {
  MOCK_NOTICE: matchBoth('mockNotices', notice.id),
  // The notice the mockNewNotice launch argument publishes, which a sync
  // notifies about (.maestro/15-background-sync.yaml).
  MOCK_NEW_NOTICE: matchEither(
    enMock.mockNewNotice.title,
    zhMock.mockNewNotice.title,
  ),
  // As data/courseNames shows a course in each language.
  MOCK_COURSE: matchCourseName(course),
  MOCK_ASSIGNMENT: matchBoth('mockAssignments', assignment),
  MOCK_ASSIGNMENT_ATTACHMENT: matchBoth(
    'mockAssignments',
    assignment,
    a => a.attachment.name,
  ),
  MOCK_SUBMITTED_ASSIGNMENT: matchBoth('mockAssignments', submittedAssignment),
  // As its submission page shows it.
  MOCK_SUBMITTED_ANSWER: matchBoth('mockAssignments', submittedAssignment, a =>
    toEditorText(a.submittedContent),
  ),
  MOCK_FILE: matchBoth('mockFiles', file),
  // Its course's row in Settings › Downloads is downloads-course-<this>.
  MOCK_FILE_COURSE_ID: escape(findItem(zhMock.mockFiles, file).courseId),
  MOCK_IMAGE_FILE: matchBoth('mockFiles', imageFile),
  MOCK_OTHER_FILE: matchBoth('mockFiles', otherFile),
  MOCK_SEARCH_TERM: searchTerm,
  MOCK_SEARCH_NOTICE: matchBoth('mockNotices', searchNotice),
  MOCK_SEARCH_ASSIGNMENT: matchBoth('mockAssignments', searchAssignment),
  MOCK_STORE_NOTICE: matchBoth('mockNotices', storeNotice.id),
  // The start of its body, to wait for its web view to render.
  MOCK_STORE_NOTICE_BODY: matchBoth('mockNotices', storeNotice.id, n => {
    const text = n.content.replace(/<[^>]+>/g, ' ').trim();
    return /\p{Script=Han}/u.test(text)
      ? text.slice(0, 8)
      : text.split(/\s+/).slice(0, 3).join(' ');
  }),
  MOCK_STORE_COURSE: matchCourseName(storeCourse),
  MOCK_STORE_ASSIGNMENT: matchBoth('mockAssignments', storeAssignment),
  MOCK_STORE_FILE: matchBoth('mockFiles', storeFile),
  MOCK_STORE_SWIPE_NOTICE: matchBoth('mockNotices', storeSwipeNotice),
};
for (const [listName, id] of [
  ['mockNotices', searchNotice],
  ['mockAssignments', searchAssignment],
]) {
  for (const list of [enMock[listName], zhMock[listName]]) {
    if (!findItem(list, id).title.includes(searchTerm)) {
      throw new Error(`Mock item ${id} doesn't contain "${searchTerm}"`);
    }
  }
}

// The store screenshots search for the start of a course's name, 量子 or, in
// English (STORE_SEARCH_TERM, from scripts/e2e/store-screenshots.sh),
// Quantum; the results include notice 1, of that course.
const storeSearchTerm = process.env.STORE_SEARCH_TERM || '量子';
if (
  !matchCourseName(findItem(zhMock.mockCourses, notice.courseId)).includes(
    storeSearchTerm,
  )
) {
  throw new Error(
    `Mock item ${notice.id} isn't from a course with "${storeSearchTerm}"`,
  );
}

// The translation keys the flows use, in every folder of .maestro/, the
// Electron app's Playwright tests (electron/e2e, `text('T_<key>')`) and the
// Mac app's UI tests (ios/learnXUITests/Mac, `value("T_<key>")`).
const maestro = join(root, '.maestro');
const flows = readdirSync(maestro, { recursive: true })
  .map(name => join(maestro, name))
  .filter(path => path.endsWith('.yaml'));
const electronE2E = join(root, 'electron', 'e2e');
const specs = readdirSync(electronE2E)
  .map(name => join(electronE2E, name))
  .filter(path => path.endsWith('.ts'));
const macTests = join(root, 'ios', 'learnXUITests', 'Mac');
const macSources = readdirSync(macTests)
  .map(name => join(macTests, name))
  .filter(path => path.endsWith('.swift'));
const keys = new Set([
  ...flows.flatMap(path =>
    [...readFileSync(path, 'utf8').matchAll(/\$\{T_(\w+)\}/g)].map(m => m[1]),
  ),
  ...specs.flatMap(path =>
    [...readFileSync(path, 'utf8').matchAll(/'T_(\w+)'/g)].map(m => m[1]),
  ),
  ...macSources.flatMap(path =>
    [...readFileSync(path, 'utf8').matchAll(/"T_(\w+)"/g)].map(m => m[1]),
  ),
]);

const lines = Object.entries(mock).map(([key, value]) => `${key}=${value}`);
lines.push(`STORE_SEARCH_TERM=${storeSearchTerm}`);
for (const key of [...keys].sort()) {
  if (typeof en[key] !== 'string' || typeof zh[key] !== 'string') {
    throw new Error(`No translation "${key}" (used as \${T_${key}})`);
  }
  // Android and the Electron app write English in sentence case
  // (helpers/sentenceCase), Apple platforms in Title Case: either matches.
  const sentence = toSentenceCase(en[key]);
  lines.push(
    `T_${key}=${sentence === en[key] ? '' : `${escape(sentence)}|`}${matchEither(en[key], zh[key])}`,
  );
}
console.log(lines.join('\n'));
