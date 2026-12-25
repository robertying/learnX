import type { File } from 'data/types/state';
import { t } from 'helpers/i18n';

/** One of a course's file categories and how many of its files are in it. */
export interface FileCategorySummary {
  /** Missing for the files that have no category. */
  id?: string;
  title: string;
  count: number;
}

/**
 * The title and subtitle of a category's page: its name (the files with no
 * category when `id` is missing), then whose files they are.
 */
export const getFileCategoryHeader = (
  courseName: string | undefined,
  id: string | undefined,
  category: File['category'],
): [string?, string?] => [
  id ? category?.title : t('uncategorized'),
  courseName && `${courseName} · ${t('files')}`,
];

/** The file's category, unless it has no name to show. */
const getCategory = ({ category }: File) =>
  category?.title.trim() ? category : undefined;

/**
 * The files in the category `id`, or those with no category when it's
 * missing, in the order they came.
 */
export const filterFilesByCategory = (
  files: readonly File[],
  id: string | undefined,
) => files.filter(file => getCategory(file)?.id === id);

/**
 * A course's file categories in the order they were made, then the files with
 * none, if any. Empty when no file has a category, which is also how the files
 * come when the server's categories couldn't be fetched.
 */
export const summarizeFileCategories = (
  files: readonly File[],
): FileCategorySummary[] => {
  const categories = new Map(
    files
      .map(getCategory)
      .filter(category => !!category)
      .map(category => [category.id, category]),
  );
  if (!categories.size) {
    return [];
  }
  const count = (id?: string) => filterFilesByCategory(files, id).length;
  const uncategorized = count();
  return [
    ...[...categories.values()]
      .sort(
        (a, b) =>
          Date.parse(a.creationTime) - Date.parse(b.creationTime) ||
          a.id.localeCompare(b.id),
      )
      .map(({ id, title }) => ({ id, title, count: count(id) })),
    ...(uncategorized
      ? [{ title: t('uncategorized'), count: uncategorized }]
      : []),
  ];
};
