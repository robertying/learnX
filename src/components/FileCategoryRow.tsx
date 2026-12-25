import { StyleSheet, View } from 'react-native';
import { CardGutter } from 'components/CardRow';
import CardWrapper from 'components/CardWrapper';
import SystemIcon from 'components/SystemIcon';
import { Caption, Text, useTextIconSize } from 'components/Text';
import type { FileCategorySummary } from 'helpers/fileCategories';
import { tCount } from 'helpers/i18n';
import { isApple, isElectron } from 'helpers/platform';
import { useTheme } from 'theme';

export interface FileCategoryRowProps {
  data: FileCategorySummary;
  onPress: () => void;
  /** The last of its section, with no separator under it. */
  last?: boolean;
}

/**
 * A category of a course's files, which opens the files in it: its name and
 * how many it has. Material lists don't show a chevron.
 */
const FileCategoryRow: React.FC<FileCategoryRowProps> = ({
  data: { title, count },
  onPress,
  last,
}) => {
  const theme = useTheme();
  const chevronSize = useTextIconSize('footnote');
  return (
    <CardWrapper
      actionsDisabled
      testID="file-category"
      accessibilityLabel={`${title}, ${tCount('downloadsOneFile', 'downloadsFileCount', count)}`}
      last={last}
      onPress={onPress}
    >
      <View style={styles.root}>
        <CardGutter />
        <Text numberOfLines={1} style={styles.title}>
          {title}
        </Text>
        <Caption variant="body" style={styles.count}>
          {count}
        </Caption>
        {isApple() || isElectron() ? (
          <SystemIcon
            testID="chevron"
            name="forward"
            size={chevronSize}
            color={theme.colors.onSurfaceMedium}
          />
        ) : null}
      </View>
    </CardWrapper>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    flex: 1,
  },
  count: {
    fontVariant: ['tabular-nums'],
  },
});

export default FileCategoryRow;
