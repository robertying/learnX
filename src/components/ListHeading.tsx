import { StyleSheet } from 'react-native';
import { Paragraph } from 'components/Text';
import { isAndroid, isApple } from 'helpers/platform';
import { useTheme } from 'theme';

/**
 * The heading of a part of a list, in each platform's way: secondary text,
 * semibold on iOS and Mac, and the primary color on Android, as `Form`'s
 * section titles there.
 */
const ListHeading: React.FC<{ children: string }> = ({ children }) => {
  const theme = useTheme();
  return (
    <Paragraph
      variant="label"
      accessibilityRole="header"
      style={[
        styles.heading,
        isApple() && styles.semibold,
        isAndroid() && { color: theme.colors.primary },
      ]}
    >
      {children}
    </Paragraph>
  );
};

const styles = StyleSheet.create({
  heading: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  semibold: {
    fontWeight: '600',
  },
});

export default ListHeading;
