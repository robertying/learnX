import { Directory, File, Paths } from 'expo-file-system';
import {
  getExtension,
  sanitizeFileName,
  stripExtension,
  withExtension,
} from 'helpers/filename';
import { getSemesterFolderName } from 'helpers/semester';
import {
  getCourseName,
  deleteDirectory,
  listCourseDownloads,
  getDownloadsDirectory,
  readCourseInfo,
  listSubdirectories,
} from 'services/files/downloads';

/** The folder Export makes in the folder people pick. */
export const EXPORT_DIR = 'learnX';
/** Where a file is renamed before it is copied out, under Caches. */
const STAGING_DIR = 'export';

/**
 * The child folder `name` of `dir`, made if missing. Looked up by listing,
 * since a folder picked on Android is a content URI that can't be joined
 * with a name like a path.
 */
const findChildDirectory = (dir: Directory, name: string) =>
  dir
    .list()
    .find(
      (entry): entry is Directory =>
        entry instanceof Directory && entry.name === name,
    ) ?? dir.createDirectory(name);

/**
 * `name`, or `name (2)`, `name (3)`… before the extension when a file of the
 * course already took it. Compare without case or Unicode composition
 * differences, which the destination file system may ignore.
 */
const makeUniqueName = (name: string, taken: Set<string>) => {
  const base = stripExtension(name);
  const extension = getExtension(name);
  const toKey = (value: string) => value.toLowerCase().normalize();
  let candidate = name;
  for (let n = 2; taken.has(toKey(candidate)); n++) {
    candidate = sanitizeFileName(base, withExtension(` (${n})`, extension));
  }
  taken.add(toKey(candidate));
  return candidate;
};

/** Names in one folder are unique, so they never tie. */
const compareByName = (a: { name: string }, b: { name: string }) =>
  a.name < b.name ? -1 : 1;

/** A course folder's files, in an order that stays the same between exports. */
const listFiles = (course: Directory) =>
  listCourseDownloads(course)
    .sort(compareByName)
    .flatMap(dir =>
      dir
        .list()
        .filter((entry): entry is File => entry instanceof File)
        .sort(compareByName),
    );

export interface ExportResult {
  exported: number;
  failed: number;
}

/**
 * Copies downloads (all of them, or one course's) into a folder people pick,
 * as `learnX/<semester>/<course>/<title>.<ext>` in the app's language. A file
 * exported before is overwritten, so exporting again brings the folder up to
 * date. Resolves to null when the picker is cancelled.
 */
export const exportDownloads = async (
  courseId?: string,
): Promise<ExportResult | null> => {
  let picked: Directory;
  try {
    picked = await Directory.pickDirectoryAsync();
  } catch (e) {
    if (/cancel/i.test((e as Error).message)) {
      return null;
    }
    throw e;
  }

  const root = findChildDirectory(picked, EXPORT_DIR);
  const result: ExportResult = { exported: 0, failed: 0 };
  // Names taken in each folder, since two courses can share a name.
  const takenByFolder = new Map<string, Set<string>>();

  const courses = listSubdirectories(getDownloadsDirectory())
    .filter(course => !courseId || course.name === courseId)
    .sort(compareByName);
  for (const course of courses) {
    const files = listFiles(course);
    if (files.length === 0) {
      continue;
    }
    const info = readCourseInfo(course);
    const folders = [
      ...(info.semesterId ? [getSemesterFolderName(info.semesterId)] : []),
      getCourseName(course, info),
    ].map(name => sanitizeFileName(name));

    let dir = root;
    for (const folder of folders) {
      dir = findChildDirectory(dir, folder);
    }
    const key = folders.join('/');
    const taken = takenByFolder.get(key) ?? new Set<string>();
    takenByFolder.set(key, taken);

    for (const file of files) {
      const name = makeUniqueName(file.name, taken);
      try {
        await copyInto(file, dir, name);
        result.exported++;
      } catch {
        result.failed++;
      }
    }
  }
  try {
    deleteDirectory(new Directory(Paths.cache, STAGING_DIR));
  } catch {}
  return result;
};

/**
 * Copies `file` into `dir` as `name`, replacing a file of that name. A copy
 * into a folder keeps the file's own name, so a file that needs another one
 * is renamed in a copy first: on Android, copying over a file in a picked
 * folder deletes it before writing and fails.
 */
const copyInto = async (file: File, dir: Directory, name: string) => {
  let source = file;
  if (name !== file.name) {
    const staging = new Directory(Paths.cache, STAGING_DIR);
    staging.create({ intermediates: true, idempotent: true });
    source = new File(staging, name);
    await file.copy(source, { overwrite: true });
  }
  await source.copy(dir, { overwrite: true });
};
