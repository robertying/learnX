import { Directory, File, Paths } from 'expo-file-system';

/**
 * Where the Electron app copies a file picked or dropped for a submission,
 * each in a folder of its own, under Caches (electron/fileShell.ts,
 * components/FileDropTarget.web). Logging out empties it with the downloads
 * (`removeFileDir`), and so does each launch.
 */
export const PICKED_DIR = 'picked';

/**
 * Deletes the Electron app's copy of a picked or dropped file, with its
 * folder, once it's uploaded. A file anywhere else (a draft's own copy, a
 * phone picker's) is left alone.
 */
export const removePickedCopy = (uri: string) => {
  const picked = `${new Directory(Paths.cache, PICKED_DIR).uri.replace(/\/+$/, '')}/`;
  // `picked/<folder>/<name>`, as the copies are made
  if (
    !uri.startsWith(picked) ||
    !/^[^/]+\/[^/]+$/.test(uri.slice(picked.length))
  ) {
    return;
  }
  try {
    const folder = new File(uri).parentDirectory;
    if (folder.exists) {
      folder.delete();
    }
  } catch {}
};
