import { waitUntilAborted, waitAtMost } from 'helpers/waitAtMost';

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('waitAtMost', () => {
  it('resolves to the value when it comes in time', async () => {
    const result = waitAtMost(Promise.resolve('ok'), 1000);
    await expect(result).resolves.toBe('ok');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('resolves to undefined once the time is up', async () => {
    const settled = jest.fn();
    void waitAtMost(new Promise(() => {}), 1000).then(settled);
    await jest.advanceTimersByTimeAsync(999);
    expect(settled).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledWith(undefined);
  });

  it('rejects when the promise rejects first', async () => {
    const result = waitAtMost(Promise.reject(new Error('no')), 1000);
    await expect(result).rejects.toThrow('no');
    expect(jest.getTimerCount()).toBe(0);
  });

  it("doesn't wait when no time is left", async () => {
    const settled = jest.fn();
    void waitAtMost(new Promise(() => {}), -5).then(settled);
    await jest.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalledWith(undefined);
  });
});

describe('waitUntilAborted', () => {
  it('resolves to the value when it comes first', async () => {
    const stop = new AbortController();
    await expect(
      waitUntilAborted(Promise.resolve('ok'), stop.signal),
    ).resolves.toBe('ok');
  });

  it('resolves to undefined once the signal aborts', async () => {
    const stop = new AbortController();
    const settled = jest.fn();
    const waiting = waitUntilAborted(new Promise(() => {}), stop.signal);
    void waiting.then(settled);
    await jest.advanceTimersByTimeAsync(1000);
    expect(settled).not.toHaveBeenCalled();
    stop.abort();
    await expect(waiting).resolves.toBeUndefined();
  });

  it("doesn't wait when the signal has already aborted", async () => {
    const stop = new AbortController();
    stop.abort();
    await expect(
      waitUntilAborted(new Promise(() => {}), stop.signal),
    ).resolves.toBeUndefined();
  });

  it('rejects when the promise rejects first', async () => {
    const stop = new AbortController();
    await expect(
      waitUntilAborted(Promise.reject(new Error('no')), stop.signal),
    ).rejects.toThrow('no');
  });

  it('is the promise itself without a signal', async () => {
    await expect(waitUntilAborted(Promise.resolve(1))).resolves.toBe(1);
  });
});
