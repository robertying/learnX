// Native menus for the page (main.ts's `menu:popup`): a card's context menu,
// drawn by the system as Windows draws its own. The header's menus are the
// page's own (Fluent UI).

export type MenuItem = { id: string; label: string };

/**
 * A label as the menu shows it: Windows and Linux menus take `&` as the
 * next letter's access key (a course "R&D" would show "RD", with D
 * underlined), so a typed `&` is doubled.
 */
const escapeMenuLabel = (label: string) => label.replaceAll('&', '&&');

/**
 * The menu's template from what the page sent (a card's actions, each an id
 * and a label), and `onChoose` for each item's click. Anything else the page
 * might send is left out.
 */
export const buildMenuTemplate = (
  items: unknown,
  onChoose: (id: string) => void,
): Electron.MenuItemConstructorOptions[] =>
  (Array.isArray(items) ? items : []).flatMap(
    (item: unknown): Electron.MenuItemConstructorOptions[] => {
      if (!item || typeof item !== 'object') {
        return [];
      }
      const { id, label } = item as Partial<MenuItem>;
      if (typeof id !== 'string' || typeof label !== 'string') {
        return [];
      }
      return [{ label: escapeMenuLabel(label), click: () => onChoose(id) }];
    },
  );

/** A point the page sent, if it is one. */
const parsePoint = (
  position: unknown,
): { x: number; y: number } | undefined => {
  if (!position || typeof position !== 'object') {
    return undefined;
  }
  const { x, y } = position as { x?: unknown; y?: unknown };
  return typeof x === 'number' &&
    Number.isFinite(x) &&
    typeof y === 'number' &&
    Number.isFinite(y)
    ? { x: Math.round(x), y: Math.round(y) }
    : undefined;
};

/**
 * Shows the menu over `win`, at `position` (the page's coordinates) or the
 * pointer, and resolves with the chosen item's id, or null when it closes
 * without a choice.
 */
export const showPopupMenu = (
  Menu: Pick<typeof Electron.Menu, 'buildFromTemplate'>,
  win: Electron.BrowserWindow,
  items: unknown,
  position: unknown,
): Promise<string | null> =>
  new Promise(resolve => {
    let settled = false;
    const settle = (value: string | null) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    const template = buildMenuTemplate(items, settle);
    if (!template.length) {
      settle(null);
      return;
    }
    Menu.buildFromTemplate(template).popup({
      window: win,
      ...parsePoint(position),
      // The menu closes before an item's click runs on some systems.
      callback: () => setTimeout(() => settle(null), 100),
    });
  });
