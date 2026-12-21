import {
  CircularProgressIndicator,
  Column,
  Text,
} from '@expo/ui/jetpack-compose';
import { useMaterialTheme } from 'theme';
import { formatPercent } from 'helpers/progress';
import type { SpinnerProps } from './Spinner.shared';
import ThemedHost from 'components/ThemedHost';

/**
 * The Material 3 `CircularProgressIndicator` (indeterminate, primary color)
 * with the percentage done under it.
 */
const Spinner: React.FC<SpinnerProps> = ({ progress, style }) => {
  const theme = useMaterialTheme();
  const label = formatPercent(progress);

  return (
    <ThemedHost matchContents style={style}>
      <Column
        horizontalAlignment="center"
        verticalArrangement={{ spacedBy: 12 }}
      >
        <CircularProgressIndicator />
        {label ? (
          <Text
            color={theme.colors.onSurfaceVariant}
            style={{ typography: 'bodyMedium' }}
          >
            {label}
          </Text>
        ) : null}
      </Column>
    </ThemedHost>
  );
};

export default Spinner;
