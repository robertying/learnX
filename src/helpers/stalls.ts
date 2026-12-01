/**
 * Measures how long JS stopped running: ticks every `interval` ms, and the
 * function it returns stops the ticks and gives the longest time beyond the
 * interval that went by without one (0 if none was late). A process the
 * system froze or suspended (Android's cached-app freezer, a phone maker's
 * battery manager, App Nap on the Mac) runs no timer until it resumes, so a
 * long stall says the wall-clock time wasn't spent working.
 */
export const watchStalls = (interval = 1_000) => {
  let last = Date.now();
  let longest = 0;
  const tick = () => {
    const now = Date.now();
    longest = Math.max(longest, now - last - interval);
    last = now;
  };
  const timer = setInterval(tick, interval);
  return () => {
    clearInterval(timer);
    // A stall can end with the stop itself, before the next tick.
    tick();
    return longest;
  };
};
