import type { PropsWithChildren, ReactNode, Ref } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import type { SwipeSide } from './CardSwipeAction.shared';

export interface CardSwipeableMethods {
  /** Slides the card back over its actions, if it isn't there already. */
  close: () => void;
}

/** Draws the action behind a side of the card, given the card's offset. */
export type RenderSwipeAction = (translation: SharedValue<number>) => ReactNode;

export type CardSwipeableProps = PropsWithChildren<{
  ref?: Ref<CardSwipeableMethods>;
  enabled: boolean;
  /** Takes the strip a swipe must not start in off the card's edges. */
  hitSlop?: { left: number };
  rowWidth: SharedValue<number>;
  /** The action a right swipe reveals; without one the card stays put. */
  renderLeading?: RenderSwipeAction;
  /** The action a left swipe reveals; without one the card stays put. */
  renderTrailing?: RenderSwipeAction;
  /** The closed card starts to follow a finger. */
  onStartDrag: () => void;
  /** The card was let go and slides open on `side`, or stays open there. */
  onWillOpen: (side: SwipeSide) => void;
  /** The card has come to rest open on `side`. */
  onOpen: (side: SwipeSide) => void;
  /** The card slides closed. */
  onWillClose: () => void;
}>;
