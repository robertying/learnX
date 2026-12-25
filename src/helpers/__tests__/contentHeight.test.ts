// The content height of the notice and assignment web views
// (helpers/preval/contentHeight.js, which components/AutoHeightWebView inlines).

const {
  isViewportLength,
  freeContentHeights,
  measureContentHeight,
} = require('helpers/preval/contentHeight.js');

describe('isViewportLength', () => {
  it.each([
    ['100vh', true],
    ['calc(100vh - 40px)', true],
    ['50.5dvh', true],
    ['80vmin', true],
    ['300px', false],
    ['100%', false],
    ['50vw', false],
    ['', false],
    [undefined, false],
  ])('%s → %s', (value, expected) => {
    expect(isViewportLength(value)).toBe(expected);
  });
});

describe('freeContentHeights', () => {
  const free = (style: Record<string, string>) => {
    freeContentHeights({ querySelectorAll: () => [{ style }] });
    return style;
  };

  it('shows everything in a box that scrolls inside a set height', () => {
    expect(
      free({ overflowY: 'auto', height: '200px', maxHeight: '300px' }),
    ).toEqual({ overflowY: 'auto', height: '', maxHeight: '' });
    expect(
      free({ overflowY: 'scroll', height: '200px', minHeight: '50px' }),
    ).toEqual({ overflowY: 'scroll', height: '', minHeight: '50px' });
  });

  it("drops heights that follow the viewport's", () => {
    expect(
      free({ overflowY: '', height: '100vh', minHeight: 'calc(1vh + 1px)' }),
    ).toEqual({ overflowY: '', height: '', minHeight: '' });
  });

  it('keeps every other height', () => {
    const style = { overflowY: 'hidden', height: '20px', maxHeight: '50%' };
    expect(free({ ...style })).toEqual(style);
  });
});

describe('measureContentHeight', () => {
  const box = (height: number) => ({
    getBoundingClientRect: () => ({ height }),
    scrollHeight: Math.round(height),
  });

  /** A page whose wrapper is `height` tall by itself, with `content` in it. */
  const buildPage = (
    height: number,
    content: number,
    {
      scrollBar = 0,
      wide = scrollBar > 0,
    }: { scrollBar?: number; wide?: boolean } = {},
  ) => {
    const style = { minHeight: '999px' };
    const getOuterHeight = () =>
      Math.max(height + scrollBar, parseFloat(style.minHeight) || 0);
    const root = {
      style,
      clientWidth: 300,
      scrollWidth: wide ? 760 : 300,
      get offsetHeight() {
        return getOuterHeight();
      },
      get clientHeight() {
        return getOuterHeight() - scrollBar;
      },
      get scrollHeight() {
        return Math.max(content, getOuterHeight() - scrollBar);
      },
    };
    const page = {
      getBoundingClientRect: () => ({ height: getOuterHeight() }),
      get scrollHeight() {
        return getOuterHeight();
      },
    };
    return {
      root,
      doc: { getElementById: () => root, documentElement: page, body: page },
    };
  };

  it('is the height of content that fits, however tall it was before', () => {
    const { root, doc } = buildPage(320, 320);
    expect(measureContentHeight(doc)).toBe(320);
    expect(root.style.minHeight).toBe('');
  });

  it('makes room for what sticks out, so the page has nothing to scroll', () => {
    const { root, doc } = buildPage(320, 705);
    expect(measureContentHeight(doc)).toBe(705);
    expect(root.scrollHeight).toBe(root.clientHeight);
  });

  it('adds the horizontal scroll bar', () => {
    const { root, doc } = buildPage(320, 705, { scrollBar: 15 });
    expect(measureContentHeight(doc)).toBe(720);
    expect(root.scrollHeight).toBe(root.clientHeight);
  });

  it('leaves room below the content for a scroll bar drawn over it', () => {
    const { root, doc } = buildPage(320, 320, { wide: true });
    expect(measureContentHeight(doc)).toBe(332);
    // The same when measured again.
    expect(measureContentHeight(doc)).toBe(332);
    expect(root.scrollHeight).toBe(root.clientHeight);
  });

  it('rounds up, and takes the tallest of the page and its body', () => {
    const getElementById = () => null;
    expect(
      measureContentHeight({
        getElementById,
        documentElement: box(100.2),
        body: box(40),
      }),
    ).toBe(101);
    expect(
      measureContentHeight({
        getElementById,
        documentElement: null,
        body: null,
      }),
    ).toBe(0);
  });
});
