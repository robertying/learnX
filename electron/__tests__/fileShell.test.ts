import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createFiles } from '../files.ts';
import fileTypes from '../../src/constants/electronFileTypes.json';
import {
  DEFAULT_RUN_LABELS,
  PREVIEW_TYPES,
  RUNNABLE_TYPES,
  clearCopies,
  createFileShell,
  toSafeName,
} from '../fileShell.ts';

let root: string;
let elsewhere: string;
let files: ReturnType<typeof createFiles>;

const dialog = {
  showOpenDialog: jest.fn(),
  showSaveDialog: jest.fn(),
  showMessageBox: jest.fn(),
};
const shell = { openPath: jest.fn(), showItemInFolder: jest.fn() };

const shellFor = (platform?: string) =>
  createFileShell({
    platform,
    dialog: dialog as never,
    shell: shell as never,
    files,
    cacheDir: path.join(root, 'Caches'),
    defaultDir: () => elsewhere,
    uniqueId: () => 'id1',
  });

/** One of the app's downloads, as the page names it. */
const download = (name: string, content: string | Buffer = 'data') => {
  const dir = path.join(root, 'Caches', 'downloads', 'course');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return { file, uri: pathToFileURL(file).href };
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'learnx-shell-'));
  elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'learnx-elsewhere-'));
  files = createFiles({
    cache: path.join(root, 'Caches'),
    document: path.join(root, 'Documents'),
  });
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(elsewhere, { recursive: true, force: true });
});

it("clears picked files' and web views' downloads' copies, and only those", () => {
  for (const dir of ['picked', 'webview-downloads']) {
    const copy = path.join(root, 'Caches', dir, 'id1');
    fs.mkdirSync(copy, { recursive: true });
    fs.writeFileSync(path.join(copy, 'a.pdf'), 'x');
  }
  const { file } = download('kept.pdf');
  clearCopies(path.join(root, 'Caches'));
  expect(fs.existsSync(path.join(root, 'Caches', 'picked'))).toBe(false);
  expect(fs.existsSync(path.join(root, 'Caches', 'webview-downloads'))).toBe(
    false,
  );
  expect(fs.existsSync(file)).toBe(true);
  // Nothing to clear.
  expect(() => clearCopies(path.join(root, 'Caches'))).not.toThrow();
});

it('names saved files without folders or forbidden characters', () => {
  expect(toSafeName('a/b:c?.pdf')).toBe('b_c_.pdf');
  expect(toSafeName('  ')).toBe('learnX');
  expect(toSafeName(undefined)).toBe('learnX');
});

it('avoids Windows device names even with extensions', () => {
  for (const name of [
    'CON',
    'prn.txt',
    'Aux.tar.gz',
    'NUL .pdf',
    'com1',
    'LPT9.doc',
    'COM².txt',
  ]) {
    expect(toSafeName(name, 'win32')).toBe(`_${name}`);
    expect(toSafeName(name, 'linux')).toBe(name);
  }
  for (const name of ['console.txt', 'com10.pdf', 'notes.aux']) {
    expect(toSafeName(name, 'win32')).toBe(name);
  }
});

it('reads its file types from the list the page shares', () => {
  expect(PREVIEW_TYPES).toEqual(fileTypes.preview);
  expect([...RUNNABLE_TYPES]).toEqual(fileTypes.runnable);
  for (const kind of ['exe', 'bat', 'ps1', 'lnk', 'desktop', 'sh', 'chm']) {
    expect(RUNNABLE_TYPES.has(kind)).toBe(true);
  }
});

describe('a file that would run a program', () => {
  const labels = {
    message: '要打开“{name}”吗？',
    detail: '此文件可在电脑上运行程序。',
    open: '打开',
    cancel: '取消',
  };
  const win = { id: 1 } as never;

  it('opens only once the user says so, Cancel focused', async () => {
    const fileShell = shellFor();
    const { file, uri } = download('作业说明.pdf.BAT');
    shell.openPath.mockResolvedValue('');
    dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
    await expect(fileShell.open(win, uri, labels)).resolves.toBe('');
    expect(shell.openPath).not.toHaveBeenCalled();
    expect(dialog.showMessageBox).toHaveBeenCalledWith(win, {
      type: 'warning',
      message: '要打开“作业说明.pdf.BAT”吗？',
      detail: labels.detail,
      buttons: ['打开', '取消'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });

    dialog.showMessageBox.mockResolvedValueOnce({ response: 0 });
    await expect(fileShell.open(win, uri, labels)).resolves.toBe('');
    expect(shell.openPath).toHaveBeenCalledWith(file);
  });

  it.each(['setup.exe.', 'setup.exe . ', 'setup.exe::$DATA', 'guide.CHM'])(
    'asks about %j, as Windows reads its name',
    async name => {
      const fileShell = shellFor();
      const { uri } = download(name);
      dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
      await fileShell.open(win, uri, labels);
      expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
      expect(shell.openPath).not.toHaveBeenCalled();
    },
  );

  it('asks in English when the page sends no labels', async () => {
    const fileShell = shellFor();
    const { uri } = download('setup.exe');
    dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
    await fileShell.open(null, uri, { message: 3, open: '' });
    expect(dialog.showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Open “setup.exe”?',
        detail: DEFAULT_RUN_LABELS.detail,
        buttons: ['Open', 'Cancel'],
      }),
    );
    expect(shell.openPath).not.toHaveBeenCalled();
  });
});

it('opens and shows only the app’s own files', async () => {
  const fileShell = shellFor();
  const { file, uri } = download('a.pdf');
  shell.openPath.mockResolvedValue('');
  await expect(fileShell.open(null, uri)).resolves.toBe('');
  expect(shell.openPath).toHaveBeenCalledWith(file);
  expect(dialog.showMessageBox).not.toHaveBeenCalled();
  fileShell.showInFolder(uri);
  expect(shell.showItemInFolder).toHaveBeenCalledWith(file);

  const outside = pathToFileURL(path.join(elsewhere, 'x')).href;
  await expect(fileShell.open(null, outside)).rejects.toThrow('Outside');
  expect(() => fileShell.showInFolder('https://example.com')).toThrow(
    'Not a file URI',
  );
  // A folder isn't a file.
  expect(() =>
    fileShell.showInFolder(pathToFileURL(path.dirname(file)).href),
  ).toThrow('Not a file');
});

it('saves a copy where the user picks, or nothing when cancelled', async () => {
  const fileShell = shellFor();
  const { uri } = download('a.pdf', 'pdf bytes');
  const target = path.join(elsewhere, 'Notes.pdf');
  dialog.showSaveDialog.mockResolvedValueOnce({
    canceled: false,
    filePath: target,
  });
  await expect(fileShell.saveAs(null, uri, 'Notes.pdf')).resolves.toBe(target);
  expect(dialog.showSaveDialog).toHaveBeenCalledWith({
    defaultPath: path.join(elsewhere, 'Notes.pdf'),
  });
  expect(fs.readFileSync(target, 'utf8')).toBe('pdf bytes');

  const win = {} as never;
  dialog.showSaveDialog.mockResolvedValueOnce({ canceled: true });
  await expect(fileShell.saveAs(win, uri, 'x')).resolves.toBeNull();
  expect(dialog.showSaveDialog).toHaveBeenLastCalledWith(win, {
    defaultPath: path.join(elsewhere, 'x'),
  });
});

it('saves text with a filter for its type', async () => {
  const fileShell = shellFor();
  const target = path.join(elsewhere, 'learnX.ics');
  dialog.showSaveDialog.mockResolvedValueOnce({
    canceled: false,
    filePath: target,
  });
  await expect(
    fileShell.saveText(null, 'learnX.ics', 'BEGIN:VCALENDAR'),
  ).resolves.toBe(target);
  expect(dialog.showSaveDialog).toHaveBeenCalledWith({
    defaultPath: target,
    filters: [{ name: 'ICS', extensions: ['ics'] }],
  });
  expect(fs.readFileSync(target, 'utf8')).toBe('BEGIN:VCALENDAR');

  dialog.showSaveDialog.mockResolvedValueOnce({ canceled: true });
  await expect(fileShell.saveText(null, 'notes', 'x')).resolves.toBeNull();
  expect(dialog.showSaveDialog).toHaveBeenLastCalledWith(
    expect.objectContaining({ filters: [] }),
  );
});

it('lets the page export into a folder the user picked', async () => {
  const fileShell = shellFor();
  dialog.showOpenDialog.mockResolvedValueOnce({
    canceled: false,
    filePaths: [elsewhere],
  });
  const uri = await fileShell.pickDirectory(null, 'Choose Export Folder');
  expect(uri).toBe(pathToFileURL(elsewhere + path.sep).href);
  expect(dialog.showOpenDialog).toHaveBeenCalledWith({
    title: 'Choose Export Folder',
    properties: ['openDirectory', 'createDirectory'],
  });
  const { file } = download('out.txt', 'exported');
  files.copy(pathToFileURL(file).href, `${uri}out.txt`, true);
  expect(fs.readFileSync(path.join(elsewhere, 'out.txt'), 'utf8')).toBe(
    'exported',
  );
  // Nothing there is the page's to delete (files.test.ts).
  expect(() => files.remove(uri!)).toThrow('Outside the app folders');

  dialog.showOpenDialog.mockResolvedValueOnce({
    canceled: true,
    filePaths: [],
  });
  await expect(fileShell.pickDirectory({} as never)).resolves.toBeNull();
});

it('copies picked files into the cache', async () => {
  const fileShell = shellFor();
  const source = path.join(elsewhere, 'Report.PDF');
  fs.writeFileSync(source, 'report');
  dialog.showOpenDialog.mockResolvedValueOnce({
    canceled: false,
    filePaths: [source],
  });
  const picked = await fileShell.pickFiles(null);
  const copy = path.join(root, 'Caches', 'picked', 'id1', 'Report.PDF');
  expect(picked).toEqual([
    {
      uri: pathToFileURL(copy).href,
      name: 'Report.PDF',
      size: 6,
      mimeType: 'application/pdf',
    },
  ]);
  expect(fs.readFileSync(copy, 'utf8')).toBe('report');
  expect(dialog.showOpenDialog).toHaveBeenCalledWith({
    properties: ['openFile'],
    filters: [],
  });

  fs.writeFileSync(path.join(elsewhere, 'data.xyz'), '');
  dialog.showOpenDialog.mockResolvedValueOnce({
    canceled: false,
    filePaths: [path.join(elsewhere, 'data.xyz')],
  });
  const win = {} as never;
  const [other] = (await fileShell.pickFiles(win, {
    images: true,
    multiple: true,
  }))!;
  expect(other.mimeType).toBeNull();
  expect(dialog.showOpenDialog).toHaveBeenLastCalledWith(win, {
    properties: ['openFile', 'multiSelections'],
    filters: [expect.objectContaining({ name: 'Images' })],
  });

  dialog.showOpenDialog.mockResolvedValueOnce({
    canceled: true,
    filePaths: [],
  });
  await expect(fileShell.pickFiles(null)).resolves.toBeNull();
});

describe('servePreview', () => {
  const fetchFile = jest.fn(
    async (url: string) => new Response(fs.readFileSync(new URL(url))),
  );
  const serve = (url: string) =>
    shellFor().servePreview(new Request(url), fetchFile);

  it('serves PDFs and pictures from the app’s folders', async () => {
    download('Lecture 1.pdf', 'pdf');
    const response = await serve(
      'app://files/cache/downloads/course/Lecture%201.pdf',
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response.text()).toBe('pdf');

    download('diagram.PNG', 'png');
    expect(
      (
        await serve('app://files/cache/downloads/course/diagram.PNG')
      ).headers.get('content-type'),
    ).toBe('image/png');
  });

  it('refuses anything else', async () => {
    download('page.html', '<script>');
    download('image.svg', '<svg>');
    expect(
      (await serve('app://files/cache/downloads/course/page.html')).status,
    ).toBe(403);
    expect(
      (await serve('app://files/cache/downloads/course/image.svg')).status,
    ).toBe(403);
    expect((await serve('app://files/cache/missing.pdf')).status).toBe(404);
    expect((await serve('app://files/other/a.pdf')).status).toBe(404);
    expect((await serve('app://files/cache')).status).toBe(404);
    expect(
      (await serve('app://files/cache/..%2F..%2F..%2Fetc%2Fpasswd.pdf')).status,
    ).toBe(404);
  });
});

describe("a web view's download", () => {
  /** A download as Electron's DownloadItem reports it, finished by `finish`. */
  const item = (
    name = 'slides.pdf',
    url = 'https://learn.tsinghua.edu.cn/file?id=1',
  ) => {
    let done: (state: string) => void = () => {};
    let savePath = '';
    const downloadItem = {
      getFilename: () => name,
      getURL: () => url,
      setSavePath: jest.fn((file: string) => {
        savePath = file;
      }),
      cancel: jest.fn(() => done('cancelled')),
      once: jest.fn(
        (_name: string, listener: (e: unknown, s: string) => void) => {
          done = state => listener({}, state);
        },
      ),
    };
    const finish = (content = 'pdf') => {
      fs.writeFileSync(savePath, content);
      done('completed');
    };
    return { downloadItem, finish, savePath: () => savePath };
  };

  it('uses the Windows-safe name in both the cache and the save dialog', async () => {
    const { downloadItem, savePath } = item('CON.pdf');
    dialog.showSaveDialog.mockResolvedValueOnce({ canceled: true });
    await expect(
      shellFor('win32').saveDownload(null, downloadItem as never),
    ).resolves.toBeNull();
    expect(path.basename(savePath())).toBe('_CON.pdf');
    expect(dialog.showSaveDialog).toHaveBeenCalledWith({
      defaultPath: path.join(elsewhere, '_CON.pdf'),
    });
  });

  it('downloads into the cache and moves where the user picked', async () => {
    const { downloadItem, finish, savePath } = item('../slides.pdf');
    const target = path.join(elsewhere, 'Lecture.pdf');
    dialog.showSaveDialog.mockResolvedValueOnce({ filePath: target });
    const saved = shellFor().saveDownload(null, downloadItem as never);
    expect(savePath()).toBe(
      path.join(root, 'Caches', 'webview-downloads', 'id1', 'slides.pdf'),
    );
    expect(dialog.showSaveDialog).toHaveBeenCalledWith({
      defaultPath: path.join(elsewhere, 'slides.pdf'),
    });
    finish();
    await expect(saved).resolves.toBe(target);
    expect(fs.readFileSync(target, 'utf8')).toBe('pdf');
    expect(
      fs.existsSync(path.join(root, 'Caches', 'webview-downloads', 'id1')),
    ).toBe(false);
  });

  it("asks over the window, and waits for a download that's still going", async () => {
    const { downloadItem, finish } = item();
    const target = path.join(elsewhere, 'slides.pdf');
    const win = {} as never;
    dialog.showSaveDialog.mockResolvedValueOnce({ filePath: target });
    const saved = shellFor().saveDownload(win, downloadItem as never);
    await new Promise(resolve => setImmediate(resolve));
    expect(dialog.showSaveDialog).toHaveBeenCalledWith(win, expect.any(Object));
    expect(fs.existsSync(target)).toBe(false);
    finish();
    await expect(saved).resolves.toBe(target);
  });

  it('cancels the download when the dialog is cancelled', async () => {
    const { downloadItem } = item();
    dialog.showSaveDialog.mockResolvedValueOnce({ canceled: true });
    await expect(
      shellFor().saveDownload(null, downloadItem as never),
    ).resolves.toBeNull();
    expect(downloadItem.cancel).toHaveBeenCalled();
    expect(
      fs.existsSync(path.join(root, 'Caches', 'webview-downloads', 'id1')),
    ).toBe(false);
  });

  it('saves nothing, and says so, when the download fails', async () => {
    const { downloadItem } = item();
    const target = path.join(elsewhere, 'slides.pdf');
    dialog.showSaveDialog.mockResolvedValueOnce({ filePath: target });
    const saved = shellFor().saveDownload(null, downloadItem as never);
    downloadItem.once.mock.calls[0][1]({}, 'interrupted');
    await expect(saved).rejects.toThrow('download interrupted');
    expect(fs.existsSync(target)).toBe(false);
    expect(
      fs.existsSync(path.join(root, 'Caches', 'webview-downloads', 'id1')),
    ).toBe(false);
  });

  it.each([
    [
      'a web address',
      'https://learn.tsinghua.edu.cn/file?id=1',
      'HostUrl=https://learn.tsinghua.edu.cn/\r\n',
    ],
    // The PDF viewer's download button saves the previewed file.
    ['the file preview', 'app://files/cache/downloads/slides.pdf', ''],
  ])(
    'marks a file from %s as from the internet on Windows',
    async (_from, url, host) => {
      const { downloadItem, finish } = item('slides.pdf', url);
      const target = path.join(elsewhere, 'slides.pdf');
      dialog.showSaveDialog.mockResolvedValueOnce({ filePath: target });
      const write = jest.spyOn(fs, 'writeFileSync');
      const saved = createFileShell({
        dialog: dialog as never,
        shell: shell as never,
        files,
        cacheDir: path.join(root, 'Caches'),
        defaultDir: () => elsewhere,
        platform: 'win32',
        uniqueId: () => 'id1',
      }).saveDownload(null, downloadItem as never);
      finish();
      await saved;
      expect(write).toHaveBeenCalledWith(
        `${target}:Zone.Identifier`,
        `[ZoneTransfer]\r\nZoneId=3\r\n${host}`,
      );
    },
  );
});
