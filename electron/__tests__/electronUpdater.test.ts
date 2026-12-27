// What patches/electron-updater@6.8.11.patch changes: a check or download
// the server stops answering fails, so updater.ts tries again later.
import { EventEmitter } from 'node:events';
import { ElectronHttpExecutor } from 'electron-updater/out/electronHttpExecutor';

const TIMEOUT = 60 * 1000;

/** A request with a time limit, as Electron's `net.request` sends events. */
const startRequest = () => {
  const request = Object.assign(new EventEmitter(), { abort: jest.fn() });
  const onTimeout = jest.fn();
  const executor = new ElectronHttpExecutor() as unknown as {
    addTimeOutHandler: (
      timed: EventEmitter,
      callback: (error: Error) => void,
      timeout: number,
    ) => void;
  };
  executor.addTimeOutHandler(request, onTimeout, TIMEOUT);
  // Comes once the request is sent, before any answer.
  request.emit('close');
  return { request, onTimeout };
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

it('ends a request the server never answers', () => {
  const { request, onTimeout } = startRequest();
  jest.advanceTimersByTime(TIMEOUT - 1);
  expect(onTimeout).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(request.abort).toHaveBeenCalledTimes(1);
  expect(onTimeout).toHaveBeenCalledWith(new Error('Request timed out'));
});

it('ends a download that stops halfway, however long it ran', () => {
  const { request, onTimeout } = startRequest();
  const response = new EventEmitter();
  request.emit('response', response);
  for (let part = 0; part < 10; part += 1) {
    jest.advanceTimersByTime(TIMEOUT - 1);
    response.emit('data', Buffer.from('part'));
  }
  expect(onTimeout).not.toHaveBeenCalled();
  jest.advanceTimersByTime(TIMEOUT);
  expect(request.abort).toHaveBeenCalledTimes(1);
  expect(onTimeout).toHaveBeenCalledTimes(1);
});

it('leaves a finished or failed request alone', () => {
  const finished = startRequest();
  const response = new EventEmitter();
  finished.request.emit('response', response);
  response.emit('end');
  const failed = startRequest();
  failed.request.emit('error', new Error('net::ERR_CONNECTION_REFUSED'));
  jest.advanceTimersByTime(TIMEOUT * 2);
  for (const { request, onTimeout } of [finished, failed]) {
    expect(request.abort).not.toHaveBeenCalled();
    expect(onTimeout).not.toHaveBeenCalled();
  }
});
