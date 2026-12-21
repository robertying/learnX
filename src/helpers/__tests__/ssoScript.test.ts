import {
  fillSSOScript,
  SSO_DEVICE_NAME_MAX_LENGTH,
  buildSSODeviceName,
} from 'helpers/ssoScript';

const script: string = require('helpers/preval/sso.preval.js');
const { runInNewContext } = require('vm') as {
  runInNewContext: (code: string, context: object) => unknown;
};

const values = {
  username: "o'brien\\",
  password: 'p\'a"s`s${x}\\n</script>',
  deviceName: 'iPhone,learnX/18.0.3',
  fingerPrint: 'abc123',
};

/**
 * Runs the filled script with only `window` defined, at the given page.
 * `find` answers the page's `querySelector`.
 */
const runAt = (
  url: string,
  find: (selector: string) => unknown = () => null,
) => {
  const location = new URL(url);
  const appendChild = jest.fn();
  const document = {
    querySelector: jest.fn(find),
    createElement: jest.fn(() => ({ textContent: '' })),
    head: { appendChild },
    documentElement: {},
  };
  const xhr = function () {} as unknown as { prototype: object };
  xhr.prototype = { open: jest.fn(), send: jest.fn() };
  const observe = jest.fn();
  const result = runInNewContext(fillSSOScript(script, values), {
    window: { location },
    document,
    XMLHttpRequest: xhr,
    MutationObserver: class {
      observe = observe;
      disconnect = jest.fn();
    },
    setInterval: jest.fn(),
  });
  return { result, document, xhr, observe, appendChild };
};

describe('fillSSOScript', () => {
  it('fills every placeholder', () => {
    expect(fillSSOScript(script, values)).not.toMatch(
      /\$\{(username|password|deviceName|fingerPrint)\}/,
    );
  });

  it('keeps quotes and backslashes in the values as they are', () => {
    const filled = fillSSOScript(script, values);
    expect(filled).toContain(`= ${JSON.stringify(values.password)};`);
    expect(filled).not.toContain("'${");
    expect(filled).toContain(`= ${JSON.stringify(values.username)};`);
  });

  it.each(['$&', "$'", '$`', '$$'])(
    'keeps %s in a password as it is',
    pattern => {
      const password = `a${pattern}b`;
      const filled = fillSSOScript(script, { ...values, password });
      expect(filled).toContain(`= ${JSON.stringify(password)};`);
    },
  );

  it('runs on the Tsinghua login page', () => {
    const { result, document } = runAt(
      'https://id.tsinghua.edu.cn/do/off/ui/auth/login/form/x/0',
    );
    expect(result).toBe(true);
    expect(document.querySelector).toHaveBeenCalled();
  });

  it.each([
    'https://example.com/login',
    'https://tsinghua.edu.cn.example.com/',
    'http://id.tsinghua.edu.cn/',
    'https://learn.tsinghua.edu.cn/f/login',
    'https://www.tsinghua.edu.cn/',
  ])('does nothing on %s', url => {
    const { result, document, observe } = runAt(url);
    expect(result).toBe(true);
    expect(document.querySelector).not.toHaveBeenCalled();
    expect(observe).not.toHaveBeenCalled();
  });

  describe('other login methods', () => {
    const LOGIN = 'https://id.tsinghua.edu.cn/do/off/ui/auth/login/form/x/0';
    const tab = (id: string) => `.dttab > [data-id="${id}"]`;

    it('hides the real-name QR code and passkey tabs', () => {
      const { appendChild } = runAt(LOGIN);
      expect(appendChild).toHaveBeenCalledTimes(1);
      const [[style]] = appendChild.mock.calls;
      expect(style.textContent).toBe(
        `${tab('smrz')}, ${tab('webAuthn')} { display: none !important; }`,
      );
    });

    it.each(['smrz', 'webAuthn'])(
      'switches to the password form when the page opens on %s',
      id => {
        const click = jest.fn();
        runAt(LOGIN, selector =>
          selector.split(', ').includes(`${tab(id)}.active`)
            ? {}
            : selector === tab('theform')
              ? { click }
              : null,
        );
        expect(click).toHaveBeenCalledTimes(1);
      },
    );

    it('stays on the password form when it is open', () => {
      const click = jest.fn();
      runAt(LOGIN, selector =>
        selector === tab('theform') ? { click } : null,
      );
      expect(click).not.toHaveBeenCalled();
    });
  });
});

describe('buildSSODeviceName', () => {
  it('names the model and the app version', () => {
    expect(buildSSODeviceName('iPhone 17 Pro', '19.4.0')).toBe(
      'iPhone 17 Pro,learnX/19.4.0',
    );
  });

  it('keeps a name of exactly the most characters', () => {
    const model = 'x'.repeat(SSO_DEVICE_NAME_MAX_LENGTH - 14);
    expect(buildSSODeviceName(model, '19.4.0')).toBe(`${model},learnX/19.4.0`);
  });

  it('cuts the longest model names short to fit', () => {
    const name = buildSSODeviceName(
      'iPad Pro (12.9-inch) (5th generation)',
      '19.4.0',
    );
    expect(name).toHaveLength(SSO_DEVICE_NAME_MAX_LENGTH);
    expect(name).toBe('iPad Pro (12.9-inch) (5th generation,learnX/19.4.0');
  });

  it('drops a space the cut leaves before the version', () => {
    const model = `${'x'.repeat(SSO_DEVICE_NAME_MAX_LENGTH - 15)} model`;
    expect(buildSSODeviceName(model, '19.4.0')).toBe(
      `${'x'.repeat(SSO_DEVICE_NAME_MAX_LENGTH - 15)},learnX/19.4.0`,
    );
  });
});
