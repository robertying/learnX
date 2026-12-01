import { watchStalls } from 'helpers/stalls';

beforeEach(() => {
  jest.useFakeTimers();
});

it('reports no stall while the ticks come on time', async () => {
  const stop = watchStalls(1_000);
  await jest.advanceTimersByTimeAsync(10_000);
  expect(stop()).toBe(0);
  expect(jest.getTimerCount()).toBe(0);
});

it('reports the longest time a tick came late', async () => {
  const stop = watchStalls(1_000);
  await jest.advanceTimersByTimeAsync(2_000);
  // Frozen for a minute: the clock moves on, no timer runs.
  jest.setSystemTime(Date.now() + 60_000);
  await jest.advanceTimersByTimeAsync(1_000);
  jest.setSystemTime(Date.now() + 5_000);
  await jest.advanceTimersByTimeAsync(1_000);
  expect(stop()).toBe(60_000);
});

it('counts a stall that ends with the stop', async () => {
  const stop = watchStalls(1_000);
  await jest.advanceTimersByTimeAsync(500);
  jest.setSystemTime(Date.now() + 30_000);
  expect(stop()).toBe(29_500);
});
