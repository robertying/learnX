// The app's keyboard commands pressed while focus is in a web view (a
// notice's or an assignment's body, courseX). A web view's page has its own
// renderer, so the keys never reach the window's page, which turns them into
// the menu bar commands (modules/menus/index.web.tsx, `getCommandForKey`). The
// main process sees them first (`before-input-event`) and hands them to the
// window's page instead.

/** A key press as the page reads it (`BridgeShortcutKey` there). */
type ForwardedKey = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
};

/** A key press as `before-input-event` reports it (`Electron.Input`). */
type Input = {
  type: string;
  key: string;
  control: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
};

/**
 * Whether a key press in a web view is one of the app's commands: F5 or
 * Ctrl+R (refresh), Ctrl+F (search), Ctrl+comma (settings), Alt+↑ and Alt+↓
 * (previous and next item) and Alt+← (back). Esc isn't: it stays with the
 * web view's page, which may have something of its own to close.
 */
export const isAppShortcut = (input: Input): boolean => {
  if (input.type !== 'keyDown') {
    return false;
  }
  const control = input.control || input.meta;
  const letter = input.key.toLowerCase();
  return (
    input.key === 'F5' ||
    (control && (letter === 'r' || letter === 'f' || input.key === ',')) ||
    (input.alt && (input.key === 'ArrowUp' || input.key === 'ArrowDown')) ||
    (input.alt && !control && !input.shift && input.key === 'ArrowLeft')
  );
};

/** The key press as the page's keyboard events carry it. */
export const toForwardedKey = (input: Input): ForwardedKey => ({
  key: input.key,
  ctrlKey: input.control,
  metaKey: input.meta,
  altKey: input.alt,
  shiftKey: input.shift,
});
