/**
 * Where the name's last dot is, or -1 when there is none. Only one after the
 * first character starts an extension: a leading dot (`.bashrc`) starts a
 * hidden name.
 */
const findExtensionDot = (filename: string) => filename.lastIndexOf('.');

/** Text after the last dot; empty when the name has no extension */
export const getExtension = (filename: string) => {
  const dot = findExtensionDot(filename);
  return dot > 0 ? filename.slice(dot + 1) : '';
};

/** The name without its last extension */
export const stripExtension = (filename: string) => {
  const dot = findExtensionDot(filename);
  return dot > 0 ? filename.slice(0, dot) : filename;
};

/** `name` with `.extension` added, or just `name` when there is none */
export const withExtension = (name: string, extension?: string | null) =>
  extension ? `${name}.${extension}` : name;

/** Bytes a file system allows in one name; most allow 255. */
const MAX_NAME_BYTES = 255;

/** Cuts a string to at most `bytes` UTF-8 bytes without splitting a character. */
const truncateBytes = (text: string, bytes: number) => {
  const encoder = new TextEncoder();
  let result = '';
  let used = 0;
  for (const char of text) {
    const size = encoder.encode(char).length;
    if (used + size > bytes) {
      break;
    }
    result += char;
    used += size;
  }
  return result;
};

/**
 * Names Windows opens as a device instead of a file: on Windows 10 also with
 * an extension or trailing spaces (`CON.pdf`, `aux .txt`). COM and LPT take
 * superscript digits too.
 */
const DEVICE_NAME = /^(?:con|prn|aux|nul|(?:com|lpt)[1-9¹²³]) *(?:\.|$)/i;

/**
 * Makes text safe as one file or folder name: path separators, characters
 * Windows and the Mac Finder reject, and control characters become `_`, and
 * leading dots (hidden files, `..`) and trailing dots and spaces are dropped.
 * A Windows device name gets a leading `_`, since a name made on any device
 * can end up on Windows. Long names are cut to fit, keeping `suffix` (an
 * extension) whole.
 */
export const sanitizeFileName = (name: string, suffix = '') => {
  const clean = (text: string) =>
    // eslint-disable-next-line no-control-regex
    text.replace(/[/\\:*?"<>|\u0000-\u001f\u007f]/g, '_');
  const safeSuffix = clean(suffix);
  const text = clean(name)
    .replace(/^[\s.]+/, '')
    .trim();
  const fit = (bytes: number) =>
    truncateBytes(
      text,
      bytes - new TextEncoder().encode(safeSuffix).length,
    ).replace(/[\s.]+$/, '');
  const base = fit(MAX_NAME_BYTES) || '_';
  return DEVICE_NAME.test(`${base}${safeSuffix}`)
    ? `_${fit(MAX_NAME_BYTES - 1)}${safeSuffix}`
    : `${base}${safeSuffix}`;
};

/**
 * The name a file is saved or shared under: its title with its extension, made
 * safe by `sanitizeFileName`. Every place that names a file on disk from server
 * data goes through this or `sanitizeFileName`, never a hand-built string.
 */
export const getFileName = ({
  title,
  fileType,
}: {
  title: string;
  fileType?: string | null;
}) => sanitizeFileName(title, fileType ? `.${fileType}` : '');

/** Bytes as the system shows them: 1000-based, one decimal from KB up. */
export const formatFileSize = (bytes: number) => {
  const units = ['KB', 'MB', 'GB', 'TB'];
  if (bytes < 1000) {
    return `${bytes} B`;
  }
  let value = bytes;
  let unit = -1;
  // 999.95 and up would print as 1000.0, so it moves to the next unit.
  while (value >= 999.95 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
};

/**
 * A size as Web Learning writes it ("35K", "2.3M", "44.92KB"), with a space
 * and the unit spelled as the system does ("35 KB", "2.3 MB"), keeping its
 * number. Bytes alone ("512B", a picked file's) show as `formatFileSize` does;
 * anything else as it is.
 */
export const formatServerFileSize = (size: string) => {
  const match = /^\s*(\d+(?:\.\d+)?)\s*([KMGT]?)i?B?\s*$/i.exec(size);
  if (!match) {
    return size;
  }
  const [, value, unit] = match;
  return unit
    ? `${value} ${unit.toUpperCase()}B`
    : formatFileSize(Number(value));
};
