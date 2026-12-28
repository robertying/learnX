import { StyleSheet, View } from 'react-native';

/**
 * What an empty list shows (`Empty`, a spinner), centered over the list's
 * space rather than in the list. Put it after the list: iOS finds the list
 * that a header follows down the chain of first subviews, so with this first
 * the header loses it. Then no pull-to-refresh spinner shows, and the large
 * title stays over the rows once the list has some. Touches go through this
 * to the list, which still pulls to refresh.
 *
 * Inside the list it would have to stretch the content to the list's height
 * (`flexGrow`), and iOS adds the header's and tab bar's insets on top of
 * that (`contentInsetAdjustmentBehavior`), so the list would scroll with
 * nothing in it.
 */
const ListPlaceholder: React.FC<React.PropsWithChildren> = ({ children }) => (
  <View pointerEvents="none" style={styles.root}>
    {children}
  </View>
);

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default ListPlaceholder;
