// The image placeholders of the notice and assignment web views
// (helpers/preval/imagePlaceholders.js, which helpers/html inlines).

const {
  getImageRatio,
  showImagePlaceholders,
} = require('helpers/preval/imagePlaceholders.js');

type Listener = (event: { target: unknown }) => void;

const fakeImage = (
  style: { width?: string; height?: string } = {},
  attributes: Record<string, string> = {},
  complete = false,
) => {
  const classes = new Set<string>();
  return {
    complete,
    style: { aspectRatio: '', ...style },
    getAttribute: (name: string) => attributes[name] ?? null,
    classList: {
      add: (name: string) => classes.add(name),
      remove: (...names: string[]) => names.forEach(n => classes.delete(n)),
      contains: (name: string) => classes.has(name),
    },
    classes,
  };
};

const fakeRoot = (images: ReturnType<typeof fakeImage>[]) => {
  const listeners: Record<string, Listener> = {};
  return {
    querySelectorAll: () => images,
    addEventListener: (type: string, listener: Listener, capture: boolean) => {
      expect(capture).toBe(true);
      listeners[type] = listener;
    },
    listeners,
  };
};

describe('getImageRatio', () => {
  it.each([
    [{ width: '800px', height: '380px' }, {}, '800 / 380'],
    [{ width: '800', height: '380.5px' }, {}, '800 / 380.5'],
    [{}, { width: '640', height: '480' }, '640 / 480'],
    [{ width: '800px' }, { height: '400' }, '800 / 400'],
    [{ height: '380px' }, {}, null],
    [{ width: '50%', height: '380px' }, {}, null],
    [{ width: '0px', height: '380px' }, {}, null],
    [{}, {}, null],
  ])('%j %j → %s', (style, attributes, expected) => {
    expect(getImageRatio(fakeImage(style, attributes))).toBe(expected);
  });
});

describe('showImagePlaceholders', () => {
  it('holds the shape of a loading image until it loads', () => {
    const img = fakeImage({ width: '800px', height: '380px' });
    const root = fakeRoot([img]);
    showImagePlaceholders(root);
    expect([...img.classes]).toEqual(['learnx-image-loading']);
    expect(img.style.aspectRatio).toBe('800 / 380');

    root.listeners.load({ target: img });
    expect([...img.classes]).toEqual([]);
    expect(img.style.aspectRatio).toBe('');
  });

  it('gives an image of unknown shape a fixed size until it fails', () => {
    const img = fakeImage({ height: '380px' });
    const root = fakeRoot([img]);
    showImagePlaceholders(root);
    expect(img.classes).toEqual(
      new Set(['learnx-image-unsized', 'learnx-image-loading']),
    );
    expect(img.style.aspectRatio).toBe('');

    root.listeners.error({ target: img });
    expect([...img.classes]).toEqual([]);
  });

  it('leaves images that already loaded, and other loads, alone', () => {
    const loaded = fakeImage({ width: '1px', height: '1px' }, {}, true);
    const root = fakeRoot([loaded]);
    showImagePlaceholders(root);
    expect([...loaded.classes]).toEqual([]);
    expect(loaded.style.aspectRatio).toBe('');

    loaded.style.aspectRatio = '2 / 1';
    root.listeners.load({ target: loaded });
    root.listeners.load({ target: {} });
    expect(loaded.style.aspectRatio).toBe('2 / 1');
  });
});
