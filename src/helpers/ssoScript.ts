export interface SSOScriptValues {
  username: string;
  password: string;
  deviceName: string;
  fingerPrint: string;
}

/**
 * Fills in the login page script (`helpers/preval/sso.js`). Each quoted
 * `'${name}'` placeholder there is replaced by a JSON string literal, so any
 * value, quotes, backslashes and `$` included, comes out as the same string.
 * The literal comes from a function: as a replacement string, a `$&`, `$'`,
 * `` $` `` or `$$` in a password would be read as a replacement pattern.
 */
export const fillSSOScript = (script: string, values: SSOScriptValues) =>
  Object.entries(values).reduce(
    (filled, [name, value]) =>
      filled.replaceAll(`'\${${name}}'`, () => JSON.stringify(value)),
    script,
  );

/**
 * The most characters id.tsinghua.edu.cn saves as a trusted browser's name.
 * A longer name fails the save (the page says 未知异常) and the device is never
 * trusted. The server doesn't publish the limit; a 49-character name saved
 * and a 51-character one doesn't (issue 1991, "iPad Pro (12.9-inch) (5th
 * generation),learnX/19.4.0").
 */
export const SSO_DEVICE_NAME_MAX_LENGTH = 50;

/**
 * The name learnX gives its trusted browser, `<model>,learnX/<version>` like
 * the page's own `ios,Safari/18.0`, with the model cut short to fit.
 */
export const buildSSODeviceName = (model: string, appVersion: string) => {
  const suffix = `,learnX/${appVersion}`;
  return (
    model
      .slice(0, Math.max(0, SSO_DEVICE_NAME_MAX_LENGTH - suffix.length))
      .trimEnd() + suffix
  );
};
