import { View } from 'react-native';
import type { CardSwipeableProps } from './CardSwipeable.shared';

export type { CardSwipeableMethods } from './CardSwipeable.shared';

/** The Electron app's cards don't swipe: a mouse has the menu and hover buttons. */
const CardSwipeable: React.FC<CardSwipeableProps> = ({ children }) => (
  <View>{children}</View>
);

export default CardSwipeable;
