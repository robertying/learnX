type Listener = (sizeKB: number) => void;

let listener: Listener | undefined;
let largestKB = 0;

/**
 * Has `onLargest` told the size in KB of each response larger than any before
 * it in this launch. Reporting lives in `services/crashReporting`, which the
 * data layer doesn't import.
 */
export const watchLargestResponse = (onLargest: Listener) => {
  listener = onLargest;
};

/**
 * React Native's fetch, which also tells the watcher of the largest response
 * so far. A response that never arrived whole isn't measured.
 */
export const fetchMeasured: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  try {
    // Shares the body, which stays unread for the caller.
    const { size } = await response.clone().blob();
    const sizeKB = Math.round(size / 1024);
    if (sizeKB > largestKB) {
      largestKB = sizeKB;
      listener?.(sizeKB);
    }
  } catch {
    // Measuring must never be the reason a request fails.
  }
  return response;
};
