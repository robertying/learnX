import {
  filterFilesByCategory,
  getFileCategoryHeader,
  summarizeFileCategories,
} from 'helpers/fileCategories';
import { makeFile } from 'test-utils/fixtures/cards';
import { mockLocale } from 'test-utils/locale';

const makeCategory = (id: string, title: string, creationTime: string) => ({
  id,
  title,
  creationTime,
});
const slides = makeCategory('s', 'Slides', '2026-09-01T08:00:00+08:00');
// Made before Slides, though its time reads later as text.
const labs = makeCategory('l', 'Labs', '2026-09-01T00:30:00+01:00');
const files = [
  makeFile({ id: '1', category: slides }),
  makeFile({ id: '2', category: undefined }),
  makeFile({ id: '3', category: labs }),
  makeFile({ id: '4', category: slides }),
];

it('counts the files of each category, in the order they were made', () => {
  expect(summarizeFileCategories(files)).toEqual([
    { id: 'l', title: 'Labs', count: 1 },
    { id: 's', title: 'Slides', count: 2 },
    { title: '(Uncategorized)', count: 1 },
  ]);
});

it('keeps an order for categories made at the same time', () => {
  const later = { ...labs, creationTime: slides.creationTime };
  expect(
    summarizeFileCategories([files[0], makeFile({ category: later })]).map(
      c => c.id,
    ),
  ).toEqual(['l', 's']);
});

it('leaves out the uncategorized files when there are none', () => {
  expect(summarizeFileCategories([files[0]])).toEqual([
    { id: 's', title: 'Slides', count: 1 },
  ]);
});

it('has no categories when no file has one', () => {
  expect(summarizeFileCategories([files[1]])).toEqual([]);
  expect(summarizeFileCategories([])).toEqual([]);
});

it('takes a category with no name for none', () => {
  const unnamed = makeFile({ id: '5', category: { ...labs, title: ' ' } });
  expect(summarizeFileCategories([unnamed])).toEqual([]);
  expect(filterFilesByCategory([...files, unnamed], undefined)).toEqual([
    files[1],
    unnamed,
  ]);
});

it("picks a category's files in the order they came", () => {
  expect(filterFilesByCategory(files, 's').map(f => f.id)).toEqual(['1', '4']);
});

it("titles a category's page with its name and the course's", () => {
  expect(getFileCategoryHeader('Calculus', 's', slides)).toEqual([
    'Slides',
    'Calculus · Files',
  ]);
  expect(getFileCategoryHeader('Calculus', undefined, undefined)[0]).toBe(
    '(Uncategorized)',
  );
  expect(getFileCategoryHeader(undefined, 'gone', undefined)).toEqual([
    undefined,
    undefined,
  ]);
  mockLocale.current = 'zh';
  expect(getFileCategoryHeader('微积分', undefined, undefined)).toEqual([
    '（未分类）',
    '微积分 · 文件',
  ]);
});
