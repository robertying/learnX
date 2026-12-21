import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ActionBar, { BarAction } from 'components/ActionBar';
import Divider from 'components/Divider';
import Logo from 'components/Logo';
import SystemIcon from 'components/SystemIcon';
import {
  Caption,
  Headline,
  textStyles,
  Title,
  useFontScale,
} from 'components/Text';
import { openLink } from 'helpers/openLink';
import type { SystemIconName } from 'helpers/systemIcons';
import { useTheme } from 'theme';
import { isApple } from 'helpers/platform';
import PageColumn from 'constants/PageColumn';

export interface Feature {
  icon: SystemIconName;
  title: string;
  body: string;
  /** A web page linked under the body, shown without its scheme. */
  link?: string;
}

export interface FeatureListProps {
  title: string;
  features: Feature[];
  /** The app icon's X above the title, for the welcome page. */
  logo?: boolean;
  /** The filled button at the bottom. */
  action: BarAction;
  /** A text button beside or under it, such as Full Changelog. */
  secondaryAction?: BarAction;
  /** Shown in a sheet, which starts below the status bar. */
  sheet?: boolean;
  testID?: string;
}

const apple = isApple();

/** A web address as people read it: "tsinghua.app/learnX". */
const formatLink = (text: string) => text.replace(/^https?:\/\//, '');

/**
 * A page of features under a title, with a button at the bottom: Apple's
 * "Welcome to" and "What's New" sheets on iOS, iPadOS and Mac (centered
 * title, symbols in the accent color), and a Material 3 page on Android
 * (start-aligned title, icons in tonal circles), which the Electron app draws
 * too, in its own colors. The welcome page and What's New both use it.
 */
const FeatureList: React.FC<FeatureListProps> = ({
  title,
  features,
  logo,
  action,
  secondaryAction,
  sheet,
  testID,
}) => {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  // The scroll view's height, its content's and how far it's scrolled, for
  // whether content is hidden under the buttons.
  const scroll = useRef({ height: 0, content: 0, offset: 0 });
  const [scrolledUnder, setScrolledUnder] = useState(false);
  const [scrolledPast, setScrolledPast] = useState(false);
  const measure = (change: Partial<typeof scroll.current>) => {
    scroll.current = { ...scroll.current, ...change };
    const { height, content, offset } = scroll.current;
    setScrolledUnder(height > 0 && content - offset - height > 1);
    setScrolledPast(offset > 1);
  };
  // Symbols grow with the text (Dynamic Type, Android font scale), up to
  // about the size of the title's line.
  const fontScale = useFontScale();
  const iconScale = Math.min(Math.max(fontScale, 1), 1.6);
  const circle = 40 * iconScale;
  // Android: the circle's middle on the middle of the title's first line.
  const titleLine = (textStyles.headline.lineHeight ?? 0) * fontScale;

  return (
    <View
      testID={testID}
      style={[styles.root, { backgroundColor: theme.colors.background }]}
    >
      {/* The title stays put and only the features scroll, between it and
          the buttons. Together they sit in the middle of the page when the
          features fit, as on iPad, Mac or a tall phone. The views around the
          ScrollView stay real (not flattened): a form sheet
          (react-native-screens) stretches a ScrollView it finds at the top of
          the screen to the whole sheet, over the title. */}
      <View
        collapsable={false}
        style={[
          styles.middle,
          { paddingTop: (sheet ? 0 : insets.top) + (logo ? 16 : 32) },
        ]}
      >
        <View collapsable={false} style={styles.header}>
          {logo && <Logo iosSize={96} style={styles.logo} />}
          <Title
            variant="largeTitle"
            style={styles.title}
            accessibilityRole="header"
          >
            {title}
          </Title>
        </View>
        {/* Under the title once the features scroll up under it; kept in
            the layout, so they don't move when it shows. */}
        <View
          testID={testID && `${testID}-title-divider`}
          style={!scrolledPast && styles.hidden}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Divider />
        </View>
        <ScrollView
          testID={testID && `${testID}-scroll`}
          style={styles.scroll}
          contentContainerStyle={styles.content}
          alwaysBounceVertical={false}
          onLayout={event =>
            measure({ height: event.nativeEvent.layout.height })
          }
          onContentSizeChange={(_, height) => measure({ content: height })}
          onScroll={event =>
            measure({ offset: event.nativeEvent.contentOffset.y })
          }
          scrollEventThrottle={16}
        >
          <View style={styles.features}>
            {features.map(({ link, ...feature }) => (
              <View
                key={feature.title}
                style={styles.feature}
                accessible
                accessibilityLabel={[
                  feature.title,
                  feature.body,
                  ...(link ? [formatLink(link)] : []),
                ].join(', ')}
                // The row is one element to VoiceOver and TalkBack, so it
                // opens its link itself.
                {...(link && {
                  accessibilityRole: 'link' as const,
                  accessibilityActions: [{ name: 'activate' }],
                  onAccessibilityAction: () => openLink(link),
                })}
              >
                <View
                  testID="feature-icon"
                  style={[
                    styles.iconBox,
                    apple
                      ? { width: circle, height: undefined }
                      : {
                          width: circle,
                          height: circle,
                          borderRadius: circle / 2,
                          backgroundColor: theme.colors.primaryContainer,
                        },
                  ]}
                >
                  <SystemIcon
                    name={feature.icon}
                    size={(apple ? 30 : 24) * iconScale}
                    color={
                      apple
                        ? theme.colors.primary
                        : theme.colors.onPrimaryContainer
                    }
                  />
                </View>
                <View
                  style={[
                    styles.featureText,
                    !apple && { paddingTop: (circle - titleLine) / 2 },
                  ]}
                >
                  <Headline>{feature.title}</Headline>
                  <Caption variant="subheadline">{feature.body}</Caption>
                  {link && (
                    <Caption
                      testID="feature-link"
                      variant="subheadline"
                      style={{ color: theme.colors.primary }}
                      onPress={() => openLink(link)}
                    >
                      {formatLink(link)}
                    </Caption>
                  )}
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      </View>
      <ActionBar
        action={action}
        secondaryAction={secondaryAction}
        scrolledUnder={scrolledUnder}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  hidden: {
    opacity: 0,
  },
  middle: {
    flex: 1,
    justifyContent: 'center',
  },
  header: {
    width: '100%',
    maxWidth: PageColumn.maxWidth,
    alignSelf: 'center',
    paddingHorizontal: PageColumn.textMargin,
  },
  // As tall as the features, up to the room left between the title and the
  // buttons.
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  content: {
    width: '100%',
    maxWidth: PageColumn.maxWidth,
    alignSelf: 'center',
    paddingHorizontal: PageColumn.textMargin,
    paddingBottom: 24,
  },
  // The app icon image has room around it: less pulled in below than Logo's
  // default, so it clears the title. Android's X is its own box, at the
  // title's start.
  logo: {
    alignSelf: apple ? 'center' : 'flex-start',
    marginBottom: apple ? -8 : 16,
  },
  title: {
    textAlign: apple ? 'center' : 'auto',
    marginTop: 8,
    marginBottom: 32,
  },
  features: {
    gap: 28,
  },
  // Each icon lines up with the first line of its title, however many lines
  // the text below takes.
  feature: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 16,
  },
  // A column as wide as Android's tonal circle, so every title starts at the
  // same place. On Apple platforms the symbol's top lines up with the top of
  // the title's letters, as in Apple's own welcome sheets (Reminders).
  iconBox: {
    alignItems: 'center',
    justifyContent: apple ? 'flex-start' : 'center',
    paddingTop: apple ? 4 : 0,
  },
  featureText: {
    flex: 1,
    gap: 6,
    paddingTop: 2,
    paddingBottom: 2,
  },
});

export default FeatureList;
