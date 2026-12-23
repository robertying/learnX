import { fetchMeasured, watchLargestResponse } from 'data/responseSize';

// The Response of the fetch React Native installs, which keeps its body as a
// Blob if there is a FileReader when it loads.
const originalFileReader = globalThis.FileReader;
globalThis.FileReader ??= class {} as typeof FileReader;
const { Response: PolyfillResponse } = jest.requireActual<{
  Response: typeof globalThis.Response;
}>('whatwg-fetch/dist/fetch.umd.js');
globalThis.FileReader = originalFileReader;

const originalFetch = globalThis.fetch;
const fetchMock = jest.fn();
const onLargest = jest.fn();

beforeAll(() => {
  globalThis.fetch = fetchMock as typeof fetch;
  watchLargestResponse(onLargest);
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

const respond = (kilobytes: number) => {
  const response = new PolyfillResponse(
    new Blob(['x'.repeat(kilobytes * 1024)]),
  );
  fetchMock.mockResolvedValueOnce(response);
  return response;
};

it('tells of the largest response so far', async () => {
  for (const kilobytes of [20, 5, 20, 300]) {
    respond(kilobytes);
    await fetchMeasured('https://learn.tsinghua.edu.cn/list');
  }
  expect(onLargest.mock.calls).toEqual([[20], [300]]);
});

it('sends the request as given and returns its response unread', async () => {
  const response = respond(1);
  const init = { method: 'POST' };
  await expect(fetchMeasured('https://a.b/c', init)).resolves.toBe(response);
  expect(fetchMock).toHaveBeenLastCalledWith('https://a.b/c', init);
  expect(response.bodyUsed).toBe(false);
  expect((await response.blob()).size).toBe(1024);
});

it('returns a response it cannot measure', async () => {
  const response = respond(1);
  await response.blob();
  await expect(fetchMeasured('https://a.b/c')).resolves.toBe(response);
});

it('fails as the request does', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
  await expect(fetchMeasured('https://a.b/c')).rejects.toThrow(
    'Network request failed',
  );
});
