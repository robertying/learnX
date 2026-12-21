// What the page does with files outside learnX's own folders, always through
// a dialog the user answers or the system's own apps: opening a download in
// its default app, showing it in the file manager, saving a copy where the
// user picks (Save As), saving what a web view downloads, picking a folder
// for an export, picking files to submit, and serving a download to the file
// preview (`app://files/`).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { markDownloaded } from './files.ts';
import { readShared } from './shared.ts';

const fileTypes = readShared('electronFileTypes.json');

/**
 * Where picked files are copied, under the cache folder, as the page names
 * it (src/services/files/picked.ts, which deletes a copy once it's uploaded).
 */
export const PICKED_DIR = 'picked';

/**
 * Where a web view's download is written while the user picks where it goes,
 * under the cache folder.
 */
export const WEBVIEW_DOWNLOADS_DIR = 'webview-downloads';

/**
 * A download a web view or the file preview started (Electron's
 * `DownloadItem`).
 */
export type WebviewDownload = Pick<
  Electron.DownloadItem,
  'getFilename' | 'getURL' | 'setSavePath' | 'cancel' | 'once'
>;

/**
 * What the file preview may show (`app://files/`), by extension: PDFs in
 * Chromium's viewer, and images. Anything else (a page, a script, an SVG
 * that could run one) is refused. The page reads the same list.
 */
export const PREVIEW_TYPES: Record<string, string> = fileTypes.preview;

/**
 * What opening in its default app would run as a program (an .exe, a
 * script, a shortcut, a Linux .desktop file): asked about first.
 */
export const RUNNABLE_TYPES = new Set(fileTypes.runnable);

/**
 * The confirmation before opening a file that would run, in the page's
 * language (`shell:open`); English until it sends its own.
 */
type RunLabels = {
  message: string;
  detail: string;
  open: string;
  cancel: string;
};
export const DEFAULT_RUN_LABELS: RunLabels = {
  message: 'Open “{name}”?',
  detail:
    'This file can run programs on your computer. Open it only if you trust it.',
  open: 'Open',
  cancel: 'Cancel',
};

/** The labels the page sent, where they're text, over the defaults. */
const runLabelsOf = (given: unknown): RunLabels => {
  const labels = { ...DEFAULT_RUN_LABELS };
  for (const key of Object.keys(DEFAULT_RUN_LABELS) as (keyof RunLabels)[]) {
    const value = (given as Record<string, unknown> | null)?.[key];
    if (typeof value === 'string' && value) {
      labels[key] = value;
    }
  }
  return labels;
};

/** Types a picked file is reported as, by extension; others are generic. */
const PICKED_TYPES: Record<string, string> = {
  ...PREVIEW_TYPES,
  txt: 'text/plain',
  zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  heic: 'image/heic',
};

const getExtension = (name: string) =>
  path.extname(name).slice(1).toLowerCase();

/**
 * Whether opening a file would run a program, by its extension as written
 * or as Windows reads it: Windows ignores dots and spaces at the end of a
 * name (`setup.exe.` is setup.exe), and `name:stream` names one of a file's
 * streams (`setup.exe::$DATA` is setup.exe's contents).
 */
export const runsAsProgram = (file: string): boolean => {
  const name = path.basename(file);
  const asWindowsReads = name.replace(/:.*$/, '').replace(/[. ]+$/, '');
  return [name, asWindowsReads].some(form =>
    RUNNABLE_TYPES.has(getExtension(form)),
  );
};

/** A name for a file the user saves: no folders, nothing the system forbids. */
export const toSafeName = (
  name: unknown,
  platform: string = process.platform,
): string => {
  const base = path
    .basename(typeof name === 'string' ? name : '')
    .replace(/[\\/:*?"<>|]/g, '_');
  const filename = base.trim() || 'learnX';
  // Windows treats the stem before the first dot as a device even with
  // an extension. COM and LPT also accept superscript digits.
  if (
    platform === 'win32' &&
    /^(?:con|prn|aux|nul|(?:com|lpt)[1-9¹²³]) *(?:\.|$)/i.test(filename)
  ) {
    return `_${filename}`;
  }
  return filename;
};

/** A file picked to submit, copied into the cache. */
export type PickedFile = {
  uri: string;
  name: string;
  size: number;
  mimeType: string | null;
};

export type FileShellDeps = {
  dialog: Pick<
    Electron.Dialog,
    'showOpenDialog' | 'showSaveDialog' | 'showMessageBox'
  >;
  shell: Pick<Electron.Shell, 'openPath' | 'showItemInFolder'>;
  files: {
    grant: (dir: string) => string;
    localPath: (uri: string) => string;
    roots: () => { cache: string; document: string };
  };
  /** The cache folder's path. */
  cacheDir: string;
  /** Where save dialogs start. */
  defaultDir?: () => string;
  platform?: string;
  uniqueId?: () => string;
};

export const createFileShell = ({
  dialog,
  shell,
  files,
  cacheDir,
  defaultDir = () => '',
  platform = process.platform,
  uniqueId = () =>
    `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
}: FileShellDeps) => {
  /**
   * The path of one of learnX's own files; throws for a folder or anything
   * outside its folders.
   */
  const resolveOwnFile = (uri: unknown) => {
    const file = files.localPath(uri as string);
    if (!fs.statSync(file).isFile()) {
      throw new Error('Not a file');
    }
    return file;
  };

  const askWhereToSave = async (
    win: Electron.BrowserWindow | null,
    options: Electron.SaveDialogOptions,
  ) => {
    const result = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options);
    return result.canceled || !result.filePath ? null : result.filePath;
  };

  return {
    /**
     * Opens a download in the system's default app for its type. One that
     * would run as a program opens only once the user says so in a dialog of
     * the system's (Open, then Cancel, as Windows orders them, with Cancel
     * focused), which the page can't answer for them;
     * Windows also knows it came from the internet (`markDownloaded`).
     * Resolves to an error message, or '' when it opened or was cancelled.
     * @param labels the dialog's text, `{name}` the file's
     */
    open: async (
      win: Electron.BrowserWindow | null,
      uri: unknown,
      labels?: unknown,
    ): Promise<string> => {
      const file = resolveOwnFile(uri);
      if (runsAsProgram(file)) {
        const text = runLabelsOf(labels);
        const options: Electron.MessageBoxOptions = {
          type: 'warning',
          message: text.message.replace('{name}', path.basename(file)),
          detail: text.detail,
          buttons: [text.open, text.cancel],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
        };
        const { response } = win
          ? await dialog.showMessageBox(win, options)
          : await dialog.showMessageBox(options);
        if (response !== 0) {
          return '';
        }
      }
      return shell.openPath(file);
    },

    showInFolder: (uri: unknown) => {
      shell.showItemInFolder(resolveOwnFile(uri));
    },

    /**
     * Asks where to save a copy of a download, named `name`, and copies it
     * there. Resolves to the path saved to, or null when cancelled.
     */
    saveAs: async (
      win: Electron.BrowserWindow | null,
      uri: unknown,
      name: unknown,
    ): Promise<string | null> => {
      const source = resolveOwnFile(uri);
      const fileName = toSafeName(name, platform);
      const target = await askWhereToSave(win, {
        defaultPath: path.join(defaultDir(), fileName),
      });
      if (!target) {
        return null;
      }
      await fs.promises.copyFile(source, target);
      return target;
    },

    /**
     * Saves a download a web view started (a file linked from courseX), or
     * the file preview's PDF viewer with its download button, as the app's
     * own Save As does: the window's save dialog, starting in
     * Downloads, and on Windows the mark of a file from the internet. The
     * file downloads into the cache while the dialog is up, and moves where
     * the user picked once both are done; cancelling the dialog cancels the
     * download. Call it from `will-download`, which must set the path before
     * it returns. Resolves to the path saved to, or null when cancelled;
     * rejects when the download or the move fails.
     */
    saveDownload: async (
      win: Electron.BrowserWindow | null,
      item: WebviewDownload,
    ): Promise<string | null> => {
      const fileName = toSafeName(item.getFilename(), platform);
      const dir = path.join(cacheDir, WEBVIEW_DOWNLOADS_DIR, uniqueId());
      const partial = path.join(dir, fileName);
      fs.mkdirSync(dir, { recursive: true });
      item.setSavePath(partial);
      const finished = new Promise<string>(resolve => {
        item.once('done', (_event, state) => resolve(state));
      });
      try {
        const target = await askWhereToSave(win, {
          defaultPath: path.join(defaultDir(), fileName),
        });
        if (!target) {
          item.cancel();
          await finished;
          return null;
        }
        const state = await finished;
        if (state !== 'completed') {
          throw new Error(`download ${state}`);
        }
        await moveFile(partial, target);
        markDownloaded(target, item.getURL(), platform);
        return target;
      } finally {
        await fs.promises.rm(dir, { recursive: true, force: true });
      }
    },

    /**
     * Asks where to save text (an exported calendar) named `name`, and
     * writes it there. Resolves to the path, or null when cancelled.
     */
    saveText: async (
      win: Electron.BrowserWindow | null,
      name: unknown,
      content: unknown,
    ): Promise<string | null> => {
      const fileName = toSafeName(name, platform);
      const extension = getExtension(fileName);
      const target = await askWhereToSave(win, {
        defaultPath: path.join(defaultDir(), fileName),
        filters: extension
          ? [{ name: extension.toUpperCase(), extensions: [extension] }]
          : [],
      });
      if (!target) {
        return null;
      }
      await fs.promises.writeFile(target, String(content));
      return target;
    },

    /**
     * Asks for a folder (an export's destination) and lets the page write
     * in it. Resolves to its URI, or null when cancelled.
     * @param title the dialog's title, in the app's language (GTK's own says
     *   "Open File")
     */
    pickDirectory: async (
      win: Electron.BrowserWindow | null,
      title?: string,
    ): Promise<string | null> => {
      const options: Electron.OpenDialogOptions = {
        ...(title ? { title } : {}),
        properties: ['openDirectory', 'createDirectory'],
      };
      const result = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options);
      const [dir] = result.filePaths;
      return result.canceled || !dir ? null : files.grant(dir);
    },

    /**
     * Asks for files to submit (`images` limits it to pictures and videos)
     * and copies each into the cache, as expo-document-picker's
     * `copyToCacheDirectory` does. Resolves to the copies, or null when
     * cancelled.
     */
    pickFiles: async (
      win: Electron.BrowserWindow | null,
      {
        images = false,
        multiple = false,
      }: { images?: boolean; multiple?: boolean } = {},
    ): Promise<PickedFile[] | null> => {
      const options: Electron.OpenDialogOptions = {
        properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
        filters: images
          ? [
              {
                name: 'Images',
                extensions: [
                  'png',
                  'jpg',
                  'jpeg',
                  'gif',
                  'webp',
                  'heic',
                  'bmp',
                  'mp4',
                  'mov',
                ],
              },
            ]
          : [],
      };
      const result = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }
      return Promise.all(
        result.filePaths.map(async source => {
          const name = path.basename(source);
          const dir = path.join(cacheDir, PICKED_DIR, uniqueId());
          await fs.promises.mkdir(dir, { recursive: true });
          const target = path.join(dir, name);
          await fs.promises.copyFile(source, target);
          const { size } = await fs.promises.stat(target);
          return {
            uri: pathToFileURL(target).href,
            name,
            size,
            mimeType: PICKED_TYPES[getExtension(name)] ?? null,
          };
        }),
      );
    },

    /**
     * Serves one of learnX's files to the preview at
     * `app://files/<cache|document>/<path>`, PDFs and images only, on an
     * origin of its own so a file never reaches the app's page or its
     * bridge.
     */
    servePreview: async (
      request: Request,
      fetchFile: (url: string) => Promise<Response>,
    ): Promise<Response> => {
      const { pathname } = new URL(request.url);
      const [, root, ...rest] = pathname.split('/');
      const roots = files.roots();
      const rootUri =
        root === 'cache' || root === 'document' ? roots[root] : '';
      try {
        if (!rootUri || rest.length === 0) {
          throw new Error('Not a file');
        }
        const file = resolveOwnFile(`${rootUri}${rest.join('/')}`);
        const type = PREVIEW_TYPES[getExtension(file)];
        if (!type) {
          return new Response('Not previewable', { status: 403 });
        }
        const response = await fetchFile(pathToFileURL(file).href);
        return new Response(response.body, {
          status: 200,
          headers: {
            'Content-Type': type,
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'no-store',
          },
        });
      } catch {
        return new Response('Not found', { status: 404 });
      }
    },
  };
};

/**
 * Moves a file, copying it where a rename can't (another drive).
 */
const moveFile = async (from: string, to: string) => {
  try {
    await fs.promises.rename(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') {
      throw error;
    }
    await fs.promises.copyFile(from, to);
  }
};

/**
 * Empties, at launch, the folders of copies only needed for a while: picked
 * and dropped files (until their submission draft keeps its own,
 * data/submissionDrafts, or they're uploaded) and web views' downloads cut
 * off by a quit. The desktop has no system that clears caches as the
 * phones' do.
 */
export const clearCopies = (cacheDir: string): void => {
  for (const dir of [PICKED_DIR, WEBVIEW_DOWNLOADS_DIR]) {
    fs.rmSync(path.join(cacheDir, dir), { recursive: true, force: true });
  }
};

export type FileShell = ReturnType<typeof createFileShell>;
