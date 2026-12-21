import { buildMenuTemplate, showPopupMenu } from '../menus.ts';

type Template = { label?: string; type?: string; click?: () => void }[];

/** The template's items, as the tests click them. */
const items = (template: unknown) => template as Template;

it('keeps only the id and label the page may set', () => {
  const onChoose = jest.fn();
  const template = items(
    buildMenuTemplate(
      [
        { id: 'fav', label: 'Favorite' },
        { type: 'separator' },
        {
          id: 'all',
          label: 'All',
          type: 'radio',
          checked: true,
          enabled: false,
          sublabel: '20',
          role: 'quit',
        },
        { label: 'No id' },
        { id: 'no label' },
        null,
        'text',
      ],
      onChoose,
    ),
  );
  expect(template).toEqual([
    { label: 'Favorite', click: expect.any(Function) },
    { label: 'All', click: expect.any(Function) },
  ]);
  template[1].click?.();
  expect(onChoose).toHaveBeenCalledWith('all');
  expect(buildMenuTemplate('not a list', onChoose)).toEqual([]);
});

it('shows an ampersand in a label rather than taking it as an access key', () => {
  const [item] = items(
    buildMenuTemplate([{ id: 'course', label: 'R&D && Design' }], jest.fn()),
  );
  expect(item.label).toBe('R&&D &&&& Design');
});

describe('showPopupMenu', () => {
  const makeMenu = () => {
    const popup = jest.fn();
    const Menu = {
      buildFromTemplate: jest.fn((template: Template) => ({
        popup: (options: object) => popup(template, options),
      })),
    };
    // Electron's Menu and window, as far as showPopupMenu uses them
    return { Menu: Menu as never, popup };
  };
  const win = {} as never;

  it("resolves with the item clicked, at the page's position", async () => {
    const { Menu, popup } = makeMenu();
    const chosen = showPopupMenu(Menu, win, [{ id: 'a', label: 'A' }], {
      x: 10.4,
      y: 20.6,
    });
    const [template, options] = popup.mock.calls[0];
    expect(options).toMatchObject({ window: win, x: 10, y: 21 });
    template[0].click();
    options.callback();
    await expect(chosen).resolves.toBe('a');
  });

  it('resolves with null when closed without a choice', async () => {
    jest.useFakeTimers();
    const { Menu, popup } = makeMenu();
    const chosen = showPopupMenu(
      Menu,
      win,
      [{ id: 'a', label: 'A' }],
      'nowhere',
    );
    const [, options] = popup.mock.calls[0];
    expect(options).not.toHaveProperty('x');
    options.callback();
    jest.advanceTimersByTime(100);
    await expect(chosen).resolves.toBeNull();
    jest.useRealTimers();
  });

  it('shows nothing for an empty menu', async () => {
    const { Menu, popup } = makeMenu();
    await expect(showPopupMenu(Menu, win, [], undefined)).resolves.toBeNull();
    expect(popup).not.toHaveBeenCalled();
  });
});
