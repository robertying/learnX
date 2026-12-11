// The native window module: one window that can't open others and restores
// nothing, unless a test says otherwise (`jest.mocked(Windows.targetWindowId)`).
export const Windows = {
  supportsMultipleWindows: jest.fn(() => false),
  targetWindowId: jest.fn((): string | null => null),
  setWindowLink: jest.fn(),
  takeRestoredLink: jest.fn((): string | null => null),
  takeEarlyLink: jest.fn((): string | null => null),
  setWindowTitle: jest.fn(() => Promise.resolve()),
  openWindow: jest.fn(() => Promise.resolve()),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
};
