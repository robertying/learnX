const TSINGHUA_HOST = /(^|\.)tsinghua\.edu\.cn$/;

/** Whether `url` is on one of Tsinghua's sites, over https. */
export const isTsinghuaUrl = (url: string) => {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && TSINGHUA_HOST.test(hostname);
  } catch {
    return false;
  }
};

/**
 * `url` over https when it's a plain http URL on one of Tsinghua's sites,
 * which all serve https; null for anything else. The app allows no cleartext
 * to them, so the login cookies never go out in the clear.
 */
export const httpsTsinghuaUrl = (url: string) => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' || !TSINGHUA_HOST.test(parsed.hostname)) {
      return null;
    }
    parsed.protocol = 'https:';
    return parsed.toString();
  } catch {
    return null;
  }
};
