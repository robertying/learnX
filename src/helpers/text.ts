import { decode } from 'he';

/** Elements whose content is never shown as text. */
const HIDDEN_ELEMENTS =
  /<(style|script|head|title|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

/** Elements that start a new line on the page. */
const BLOCKS =
  'p|div|li|ul|ol|dl|dt|dd|tr|td|th|table|h[1-6]|blockquote|pre|section|article|header|footer';

/** Tags that start a new line on the page, so their text doesn't run together. */
const LINE_BREAKS = new RegExp(`<(?:br|hr|/?(?:${BLOCKS}))\\b[^>]*>`, 'gi');

/**
 * Where one line ends and the next begins: a block's end with any blocks
 * starting after it (`</p><p>`, `</li></ul><p>`), or a line break.
 */
const LINE_ENDS = new RegExp(
  `(?:</(?:${BLOCKS})\\s*>\\s*)+(?:<(?:${BLOCKS})\\b[^>]*>\\s*)*|<(?:br|hr)\\b[^>]*>`,
  'gi',
);

/** Blocks that end the snippet, which end no line before another. */
const TRAILING_BLOCK_ENDS = new RegExp(
  `(?:\\s*</(?:${BLOCKS})\\s*>)+\\s*$`,
  'i',
);

const removeHiddenHtml = (html: string) =>
  html.replace(/<!--[\s\S]*?-->/g, '').replace(HIDDEN_ELEMENTS, '');

/**
 * Plain text from an HTML snippet: comments, styles and scripts dropped, a
 * space where a paragraph, line or cell ends, other tags dropped, entities
 * decoded, and runs of two or more whitespace characters made one space.
 */
export const removeTags = (html?: string) => {
  if (!html) {
    return '';
  }

  try {
    return decode(
      removeHiddenHtml(html)
        .replace(LINE_BREAKS, ' ')
        .replace(/<[^>]*>/g, ''),
    )
      .replace(/\s\s+/g, ' ')
      .trim();
  } catch {
    return '';
  }
};

/**
 * An answer's HTML as text to edit: a line for each paragraph, block (a list
 * item, a cell) and line break, blank paragraphs kept as empty lines. The
 * server's copy can end in a stray `-->`, which is dropped.
 */
export const toEditorText = (html: string) =>
  removeHiddenHtml(html)
    .replace(/-->\s*$/, '')
    .replace(TRAILING_BLOCK_ENDS, '')
    .split(LINE_ENDS)
    .map(removeTags)
    .join('\n');

/**
 * Where to cut `text` at `index` (UTF-16 code units) without splitting an
 * emoji or other character outside the Basic Multilingual Plane into a lone
 * surrogate, which shows as a replacement box: one unit earlier when `index`
 * falls inside one.
 */
export const findCharacterBoundary = (text: string, index: number) => {
  const code = text.charCodeAt(index);
  return index > 0 && code >= 0xdc00 && code <= 0xdfff ? index - 1 : index;
};

/** `text` cut to `length` characters, ending in an ellipsis when it was longer. */
export const truncate = (text: string, length: number) =>
  text.length > length
    ? `${text.slice(0, findCharacterBoundary(text, length)).trimEnd()}…`
    : text;

/** djb2, as hex: a short, stable stand-in for a text, e.g. in a key or uid. */
export const hash = (text: string) => {
  let result = 5381;
  for (let i = 0; i < text.length; i++) {
    result = (result * 33 + text.charCodeAt(i)) % 0x100000000;
  }
  return result.toString(16);
};
