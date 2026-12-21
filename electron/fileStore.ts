// Key-value storage as files: the stand-in for expo-sqlite's kv-store and
// expo-secure-store in the Electron app. Each database is a folder under the
// app's data folder and each key one file in it, written to a temporary file
// first (and flushed to the disk) and renamed over the old one, so a crash
// mid-write leaves the old value.
import fs from 'node:fs';
import path from 'node:path';

// Names Windows reserves for devices, with or without an extension.
const reserved = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/**
 * How long a rename waits before each retry while the target is busy: about
 * five seconds in all, without blocking anything meanwhile.
 */
export const RENAME_RETRY_MS = [20, 40, 80, 160, 320, 640, 1280, 2560];

/** Errors of a rename onto a file another program briefly holds (Windows). */
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);

/**
 * A key as a file name that's valid on Windows, macOS and Linux, and maps back
 * to the key: percent-encoded, with the characters Windows rejects or treats
 * specially (`*`, `.`) encoded too, and capital letters, so keys that differ
 * only in case don't share a file where names ignore case (NTFS, APFS); a
 * device name's first letter is escaped.
 */
export const toFileName = (key: string): string => {
  const encoded = Array.from(key, c =>
    /[A-Z*.!'()~]/.test(c)
      ? `%${c.charCodeAt(0).toString(16).toUpperCase()}`
      : encodeURIComponent(c),
  ).join('');
  return reserved.test(encoded)
    ? `%${encoded.charCodeAt(0).toString(16).toUpperCase()}${encoded.slice(1)}`
    : encoded || '%';
};

const toKey = (name: string) => (name === '%' ? '' : decodeURIComponent(name));

/** A database's name as a folder name, by the same rules as a key. */
const folderName = toFileName;

/**
 * The databases under `root`. A write's rename that Windows refuses while
 * another program briefly holds the file (Defender, the search indexer, a
 * backup tool) is tried again later, as graceful-fs does, without holding up
 * the main process; a newer write of the same key while it waits is what the
 * retry renames, and one given up on is logged.
 */
export const createFileStore = (
  root: string,
  {
    rename = fs.renameSync,
    timers = { setTimeout, clearTimeout },
    log = () => {},
  }: {
    rename?: (from: string, to: string) => void;
    timers?: {
      setTimeout: typeof setTimeout;
      clearTimeout: typeof clearTimeout;
    };
    log?: (message: string) => void;
  } = {},
) => {
  const getDir = (db: string) => path.join(root, folderName(db));

  /** Every key and value in a database. */
  const readAll = (db: string): Record<string, string> => {
    const items: Record<string, string> = {};
    let names;
    try {
      names = fs.readdirSync(getDir(db));
    } catch {
      return items;
    }
    for (const name of names) {
      if (name.endsWith('.tmp')) {
        continue;
      }
      items[toKey(name)] = fs.readFileSync(path.join(getDir(db), name), 'utf8');
    }
    return items;
  };

  const getItem = (db: string, key: string): string | null => {
    try {
      return fs.readFileSync(path.join(getDir(db), toFileName(key)), 'utf8');
    } catch {
      return null;
    }
  };

  /** Renames waiting to be tried again, by the file they'd replace. */
  const retrying = new Map<string, ReturnType<typeof setTimeout>>();

  /** Stops a waiting rename, leaving its temporary file to whoever's next. */
  const stopRetrying = (file: string) => {
    timers.clearTimeout(retrying.get(file));
    retrying.delete(file);
  };

  /** Renames `file`'s temporary file over it, now or, while it's busy, later. */
  const commit = (file: string, attempt: number): void => {
    const temp = `${file}.tmp`;
    try {
      rename(temp, file);
      retrying.delete(file);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (!BUSY.has(code) || attempt >= RENAME_RETRY_MS.length) {
        retrying.delete(file);
        if (attempt === 0) {
          throw error;
        }
        log(`${path.basename(file)} not saved: ${code || String(error)}`);
        return;
      }
      retrying.set(
        file,
        timers.setTimeout(
          () => commit(file, attempt + 1),
          RENAME_RETRY_MS[attempt],
        ),
      );
    }
  };

  const setItem = (db: string, key: string, value: string | Buffer) => {
    fs.mkdirSync(getDir(db), { recursive: true });
    const file = path.join(getDir(db), toFileName(key));
    const temp = `${file}.tmp`;
    const fd = fs.openSync(temp, 'w');
    try {
      fs.writeFileSync(fd, value);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    // A rename already waiting takes this value with it.
    if (!retrying.has(file)) {
      commit(file, 0);
    }
  };

  const removeItem = (db: string, key: string) => {
    const file = path.join(getDir(db), toFileName(key));
    stopRetrying(file);
    fs.rmSync(`${file}.tmp`, { force: true });
    fs.rmSync(file, { force: true });
  };

  const clear = (db: string) => {
    for (const file of retrying.keys()) {
      if (path.dirname(file) === getDir(db)) {
        stopRetrying(file);
      }
    }
    fs.rmSync(getDir(db), { recursive: true, force: true });
  };

  return { readAll, getItem, setItem, removeItem, clear };
};

/**
 * The page's writes (`storage:set`, `storage:remove`, `storage:clear`), which
 * it sends without waiting: one that fails is logged, never thrown, which
 * would be an uncaught error in the main process (Electron's error dialog).
 * The page's copy keeps the value until the next launch reads the files.
 */
export const withLoggedWrites = (
  store: FileStore,
  log: (message: string) => void,
) => {
  const withLog =
    <A extends unknown[]>(name: string, write: (...args: A) => void) =>
    (...args: A) => {
      try {
        write(...args);
      } catch (error) {
        log(`${name}(${String(args[0])}) failed: ${(error as Error).message}`);
      }
    };
  return {
    setItem: withLog('setItem', store.setItem),
    removeItem: withLog('removeItem', store.removeItem),
    clear: withLog('clear', store.clear),
  };
};

export type FileStore = ReturnType<typeof createFileStore>;
