// What patches/app-builder-lib@26.18.0.patch changes: on Windows,
// electron-builder runs NSIS's makensis.exe itself instead of the bundle's
// makensis.cmd. A batch file runs through cmd.exe, where cross-spawn 7.1
// escapes a double quote inside an argument as "", which makensis splits at
// the next space, so a quoted value with a space (the installer's
// LegalCopyright) failed with "unterminated string".
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { getMakeNsisPath } = jest.requireActual<{
  getMakeNsisPath: (
    nsis: string,
    customBinary?: unknown,
  ) => Promise<{ path: string; env?: Record<string, string> }>;
}>('app-builder-lib/out/toolsets/windows.js');

// The layout of the NSIS bundle electron-builder downloads (nsis-bundle-3.12).
let bundle: string;
const realPlatform = process.platform;
const setPlatform = (platform: NodeJS.Platform) =>
  Object.defineProperty(process, 'platform', { value: platform });

beforeEach(() => {
  bundle = mkdtempSync(path.join(tmpdir(), 'nsis-bundle-'));
  mkdirSync(path.join(bundle, 'windows'));
  writeFileSync(path.join(bundle, 'windows', 'makensis.exe'), '');
  writeFileSync(path.join(bundle, 'makensis.cmd'), '');
  writeFileSync(path.join(bundle, 'makensis'), '');
  process.env.ELECTRON_BUILDER_NSIS_DIR = bundle;
});

afterEach(() => {
  setPlatform(realPlatform);
  delete process.env.ELECTRON_BUILDER_NSIS_DIR;
  rmSync(bundle, { recursive: true, force: true });
});

it('runs makensis.exe with its NSISDIR on Windows', async () => {
  setPlatform('win32');

  await expect(getMakeNsisPath('1.2.1')).resolves.toEqual({
    path: path.join(bundle, 'windows', 'makensis.exe'),
    env: { NSISDIR: path.join(bundle, 'windows') },
  });
});

it('runs the bundle entry point elsewhere', async () => {
  setPlatform('linux');

  await expect(getMakeNsisPath('1.2.1')).resolves.toEqual({
    path: path.join(bundle, 'makensis'),
  });
});
