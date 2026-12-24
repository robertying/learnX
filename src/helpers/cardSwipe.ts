// Where a list card's swipe goes (`components/CardSwipeable`): offsets are
// the card's, in points, positive to the right. Worklets, since they run with
// the finger.

/** The ways a card swipes: those with an action behind them. */
export interface SwipeSides {
  leading: boolean;
  trailing: boolean;
}

/**
 * How far a fling carries the card on after the finger lifts, in seconds at
 * its speed then, for choosing where the card comes to rest.
 */
const FLING_SECONDS = 0.05;

/**
 * The card's offset under a finger that moved by `drag` since the card rested
 * at `rest`, for a card that opens by `openWidth` and no further, and not at
 * all to a side without an action.
 */
export const getDragOffset = (
  rest: number,
  drag: number,
  { leading, trailing }: SwipeSides,
  openWidth: number,
) => {
  'worklet';
  return Math.min(
    leading ? openWidth : 0,
    Math.max(trailing ? -openWidth : 0, rest + drag),
  );
};

/**
 * Where the card rests once let go, after moving by `drag` from `rest` and at
 * `velocity` points a second: open by `openWidth` on a side it was swiped more
 * than half as far to, else closed. An open card stays open until it's swiped
 * back as much, and never goes straight to the other side.
 */
export const getRestOffset = (
  rest: number,
  drag: number,
  velocity: number,
  { leading, trailing }: SwipeSides,
  openWidth: number,
) => {
  'worklet';
  const distance = drag + FLING_SECONDS * velocity;
  const threshold = openWidth / 2;
  if (rest > 0) {
    return distance > -threshold ? openWidth : 0;
  }
  if (rest < 0) {
    return distance < threshold ? -openWidth : 0;
  }
  if (leading && distance > threshold) {
    return openWidth;
  }
  if (trailing && distance < -threshold) {
    return -openWidth;
  }
  return 0;
};
