import { ROAMING_ENTRY_URL } from '@robertying/thu-learn-lib';
import Urls from 'constants/Urls';

/** Web Learning over https, with the slash that ends the host. */
const LEARN_ORIGIN = `${Urls.learn}/`;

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
export const toHttpsTsinghuaUrl = (url: string) => {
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

/**
 * Whether `url` is where the SSO login hands its ticket to Web Learning: the
 * roaming entry thu-learn-lib knows, or any other address on Web Learning
 * that comes with a ticket, so the SSO page still ends there when the entry
 * moves.
 */
export const isRoamingUrl = (url: string) =>
  url.startsWith(ROAMING_ENTRY_URL) ||
  (url.startsWith(LEARN_ORIGIN) && /[?&]ticket=[^&#]/.test(url));
