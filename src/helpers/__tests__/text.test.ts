import {
  findCharacterBoundary,
  toEditorText,
  hash,
  removeTags,
  truncate,
} from 'helpers/text';

describe('removeTags', () => {
  it('drops tags and decodes entities', () => {
    expect(removeTags('<p class="x">A &amp; B</p>')).toBe('A & B');
  });

  it('drops comments, also across lines and with > inside', () => {
    expect(removeTags('before<!-- a\n> b\n-->after')).toBe('beforeafter');
  });

  it('drops tags that span lines', () => {
    expect(removeTags('<a\n href="x">link</a>')).toBe('link');
  });

  it('collapses runs of whitespace', () => {
    expect(removeTags('  one   two \n\n three ')).toBe('one two three');
  });

  it('keeps words apart across paragraphs, lines and cells', () => {
    expect(removeTags('<p>Hello</p><p>world</p>')).toBe('Hello world');
    expect(removeTags('one<br>two<br/>three')).toBe('one two three');
    expect(removeTags('<ul><li>a</li><li>b</li></ul>')).toBe('a b');
    expect(removeTags('<table><tr><td>x</td><td>y</td></tr></table>')).toBe(
      'x y',
    );
  });

  it('keeps inline tags inside a word', () => {
    expect(removeTags('<b>bold</b>er and <a href="x">li</a>nk')).toBe(
      'bolder and link',
    );
  });

  it('drops styles and scripts with their content', () => {
    expect(
      removeTags(
        '<style type="text/css">p { color: red }</style><p>Hi</p><script>alert(1)</script>',
      ),
    ).toBe('Hi');
    expect(removeTags('<STYLE>\n.a{}\n</STYLE >text')).toBe('text');
  });

  it('is empty for nothing', () => {
    expect(removeTags()).toBe('');
    expect(removeTags('')).toBe('');
  });
});

describe('toEditorText', () => {
  it('puts each block and list item on its own line', () => {
    expect(toEditorText('<div>A</div><div>B</div>')).toBe('A\nB');
    expect(
      toEditorText(
        '<p>Steps:</p>\n<ol><li>One</li><li>Two</li></ol><p>Done</p>',
      ),
    ).toBe('Steps:\nOne\nTwo\nDone');
    expect(toEditorText('<table><tr><td>a</td><td>b</td></tr></table>')).toBe(
      'a\nb',
    );
  });

  it('keeps blank paragraphs, also at the end', () => {
    expect(toEditorText('<p>A</p><p>&nbsp;</p><p>B</p>')).toBe('A\n\nB');
    expect(toEditorText('<p>A</p><p>&nbsp;</p>')).toBe('A\n');
  });

  it('breaks lines at br and hr', () => {
    expect(toEditorText('A<br>B<hr/>C')).toBe('A\nB\nC');
  });

  it('drops the stray comment end', () => {
    expect(toEditorText('<p>A</p>-->')).toBe('A');
  });

  it('is empty for nothing', () => {
    expect(toEditorText('')).toBe('');
  });
});

describe('truncate', () => {
  it('keeps short text and cuts long text before an ellipsis', () => {
    expect(truncate('short', 10)).toBe('short');
    expect(truncate('exactly 10', 10)).toBe('exactly 10');
    expect(truncate('one two three', 8)).toBe('one two…');
  });

  it('cuts before an emoji rather than through it', () => {
    // 📢 is two UTF-16 units, the cut falling between them.
    expect(truncate('通知📢请看', 3)).toBe('通知…');
    expect(truncate('通知📢请看', 4)).toBe('通知📢…');
  });
});

describe('findCharacterBoundary', () => {
  it('moves a cut inside a surrogate pair to before it', () => {
    expect(findCharacterBoundary('a📢b', 1)).toBe(1);
    expect(findCharacterBoundary('a📢b', 2)).toBe(1);
    expect(findCharacterBoundary('a📢b', 3)).toBe(3);
    expect(findCharacterBoundary('a📢b', 0)).toBe(0);
    expect(findCharacterBoundary('ab', 5)).toBe(5);
  });
});

describe('hash', () => {
  it('is stable and hex', () => {
    expect(hash('')).toBe('1505');
    expect(hash('learnX')).toBe(hash('learnX'));
    expect(hash('learnX')).toMatch(/^[0-9a-f]+$/);
    expect(hash('a')).not.toBe(hash('b'));
  });
});
