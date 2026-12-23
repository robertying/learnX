// What patches/whatwg-fetch@3.6.20.patch changes in the fetch React Native
// installs (Metro resolves `require('whatwg-fetch')` to the UMD build).

class FakeXMLHttpRequest {
  static status = 0;
  status = FakeXMLHttpRequest.status;
  statusText = '';
  responseURL = 'https://learn.tsinghua.edu.cn/';
  responseText = '';
  onload = () => {};
  open() {}
  setRequestHeader() {}
  getAllResponseHeaders() {
    return '';
  }
  send() {
    this.onload();
  }
}

/**
 * React Native's FileReader on iOS: `readAsText` gives `undefined` for bytes
 * that aren't valid in the encoding (RCTFileReaderModule resolves with nil).
 */
class FakeFileReader {
  result: unknown;
  onload = () => {};
  readAsText(blob: Blob) {
    void this.read(blob, bytes => {
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        return undefined;
      }
    });
  }
  readAsArrayBuffer(blob: Blob) {
    void this.read(blob, bytes => bytes);
  }
  private async read(blob: Blob, convert: (bytes: ArrayBuffer) => unknown) {
    this.result = convert(await blob.arrayBuffer());
    this.onload();
  }
}

// The polyfill checks for FileReader once, when it loads.
const realFileReader = globalThis.FileReader;
globalThis.FileReader = FakeFileReader as unknown as typeof FileReader;
const { fetch: polyfillFetch, Response: PolyfillResponse } =
  jest.requireActual<{
    fetch: typeof globalThis.fetch;
    Response: typeof globalThis.Response;
  }>('whatwg-fetch/dist/fetch.umd.js');

const realXMLHttpRequest = globalThis.XMLHttpRequest;
beforeAll(() => {
  globalThis.XMLHttpRequest =
    FakeXMLHttpRequest as unknown as typeof XMLHttpRequest;
});
afterAll(() => {
  globalThis.XMLHttpRequest = realXMLHttpRequest;
  globalThis.FileReader = realFileReader;
});

it('rejects a response with status 0 instead of throwing in a timer', async () => {
  FakeXMLHttpRequest.status = 0;
  await expect(polyfillFetch('https://learn.tsinghua.edu.cn/')).rejects.toEqual(
    new TypeError('Network request failed'),
  );
});

it('still resolves a response in range', async () => {
  FakeXMLHttpRequest.status = 200;
  await expect(
    polyfillFetch('https://learn.tsinghua.edu.cn/'),
  ).resolves.toMatchObject({ status: 200, ok: true });
});

it('reads a body with bytes that are not UTF-8 as text, with U+FFFD for them', async () => {
  const body = new Blob([
    '<a href="?ticket=1">',
    new Uint8Array([0xff]),
    '登录',
  ]);
  await expect(new PolyfillResponse(body).text()).resolves.toBe(
    '<a href="?ticket=1">\uFFFD登录',
  );
});

it('still reads a UTF-8 body', async () => {
  await expect(new PolyfillResponse(new Blob(['登录'])).text()).resolves.toBe(
    '登录',
  );
});

it('still reads an empty body as an empty string', async () => {
  await expect(new PolyfillResponse(new Blob([])).text()).resolves.toBe('');
});
