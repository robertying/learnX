import {
  HStack,
  Image,
  ProgressView,
  Spacer,
  Text,
  VStack,
  ZStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityElement,
  accessibilityLabel,
  background,
  fixedSize,
  font,
  foregroundStyle,
  frame,
  hidden,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  multilineTextAlignment,
  offset,
  padding,
  progressViewStyle,
  tint,
  truncationMode,
} from '@expo/ui/swift-ui/modifiers';
import {
  createLiveActivity,
  type LiveActivityEnvironment,
  type LiveActivityLayout,
} from 'expo-widgets';
// Relative, as in the widgets' layouts (UpNext.tsx).
import { withWidgetKit, type WidgetKit } from './kit';
import type { ClassActivityProps } from 'widgets/props';

/**
 * Runs in the widget extension, as the widgets' layouts do (UpNext.tsx). Every
 * size has the same arrangement: the class's state and time, its course, then
 * its room and the time left. Gray means the class is over.
 */
function ClassActivity(
  props: ClassActivityProps,
  environment: LiveActivityEnvironment,
  kit: WidgetKit,
): LiveActivityLayout {
  'widget';
  // iOS redraws an activity once, when it goes stale: the one before a class
  // at its start, in case the next never came, and the one during it at its
  // end.
  const stale = !!environment.isStale;
  const before = props.phase === 'before' && !stale;
  const over = props.phase === 'during' && stale;
  const label = before ? props.next : over ? props.ended : props.now;

  // The brand color on the Dynamic Island, always black, and elsewhere.
  const islandAccent = kit.accent({ colorScheme: 'dark' });
  const accent = kit.accent(environment);

  type Modifiers = NonNullable<Parameters<typeof Text>[0]['modifiers']>;

  // Counts down to the class's start or end, and stops at 0:00.
  const interval = before
    ? { lower: new Date(props.from), upper: new Date(props.start) }
    : { lower: new Date(props.start), upper: new Date(props.end) };
  const renderTimer = (modifiers: Modifiers, showsHours = true) => (
    <Text
      timerInterval={interval}
      countsDown
      showsHours={showsHours}
      modifiers={[monospacedDigit(), ...modifiers]}
    />
  );

  const renderLabel = (color: string) => (
    <Text
      modifiers={[
        font({ textStyle: 'footnote', weight: 'semibold' }),
        over ? kit.secondary : foregroundStyle(color),
        lineLimit(1),
      ]}
    >
      {label}
    </Text>
  );

  const renderTime = () => (
    <Text
      modifiers={[
        font({ textStyle: 'footnote', weight: 'medium' }),
        monospacedDigit(),
        kit.secondary,
        lineLimit(1),
      ]}
    >
      {props.time}
    </Text>
  );

  const renderCourse = (textStyle: 'title3' | 'headline') => (
    <Text
      modifiers={[
        font({ textStyle, weight: 'semibold' }),
        ...(over ? [kit.secondary] : []),
        lineLimit(1),
      ]}
    >
      {props.courseName}
    </Text>
  );

  // The room, and the time left at the end. A timer takes the width it's
  // offered, so it's aligned to its end. A hidden digit keeps the line's height
  // where the timer shrinks to fit or, once the class is over, is gone. Digits
  // leave the bottom of their line blank, which is taken off the space below so
  // that the timer looks as far from the edge as the first line does.
  const renderLast = (small: boolean) => {
    const timerFont = font({
      textStyle: small ? 'title3' : 'title',
      weight: 'semibold',
    });
    return (
      <HStack
        alignment="firstTextBaseline"
        spacing={0}
        modifiers={[padding({ bottom: small ? -3 : -4.5 })]}
      >
        <Text
          modifiers={[timerFont, fixedSize(), frame({ width: 0 }), hidden()]}
        >
          0
        </Text>
        <Text
          modifiers={[
            font({
              textStyle: small ? 'caption2' : 'subheadline',
              weight: 'medium',
            }),
            // Where to go matters most before the class.
            ...(before ? [] : [kit.secondary]),
            lineLimit(1),
            // Cut in the middle to keep the room number.
            truncationMode('middle'),
            // A short one fits whole beside the timer on a small Watch.
            minimumScaleFactor(small ? 0.8 : 1),
          ]}
        >
          {props.location || ' '}
        </Text>
        <Spacer minLength={8} />
        {over ? null : (
          <Text
            modifiers={[
              multilineTextAlignment('trailing'),
              lineLimit(1),
              minimumScaleFactor(0.7),
            ]}
          >
            {small ? null : (
              <Text
                modifiers={[
                  font({ textStyle: 'footnote', weight: 'medium' }),
                  kit.secondary,
                ]}
              >
                {`${before ? props.startsIn : props.endsIn}  `}
              </Text>
            )}
            {renderTimer([timerFont])}
          </Text>
        )}
      </HStack>
    );
  };

  const renderCard = (small: boolean) => (
    <VStack
      alignment="leading"
      spacing={small ? 0 : 2}
      modifiers={[
        padding({ horizontal: small ? 12 : 16, vertical: small ? 6 : 14 }),
        // iOS draws the text for a dark card on the Always-On display, but
        // keeps a white card white, as over a light wallpaper.
        ...(!small && environment.colorScheme === 'dark'
          ? [background('#000000')]
          : []),
        accessibilityElement('combine'),
      ]}
    >
      {/* The time is left out where both don't fit, as on a small Watch. */}
      <kit.ViewThatFits axes="horizontal" modifiers={[]}>
        <HStack alignment="firstTextBaseline" spacing={8}>
          {renderLabel(accent)}
          <Spacer minLength={0} />
          {renderTime()}
        </HStack>
        {renderLabel(accent)}
      </kit.ViewThatFits>
      {renderCourse(small ? 'headline' : 'title3')}
      {renderLast(small)}
    </VStack>
  );

  // The Next Class shortcut's symbol: the class is on now, or gray when over.
  const renderIcon = (size: number) => (
    <Image
      systemName="studentdesk"
      size={size}
      modifiers={[...(over ? [kit.secondary] : []), accessibilityLabel(label)]}
    />
  );
  const islandInset = 6;
  const places = [props.building, props.room].filter(place => !!place);
  // Two islands side by side, landscape and iPhone Duo leave each side of the
  // compact island 28 points, too few for a building's name or an hour with
  // its minutes and seconds.
  const limited = !!environment.isDynamicIslandLimitedInWidth;
  const compactWidth = limited ? 28 : 52;
  // The room and the timer beside it are the same size there, one that fits
  // without shrinking. iOS draws a timer that may shrink a third of a point
  // too high, so it's moved down for their digits to line up.
  const limitedSize = 9;
  const compactPlaces = limited
    ? places.filter(place => place === props.room && place.length <= 6)
    : places;

  return {
    banner: renderCard(false),
    bannerSmall: renderCard(true),
    // Inset with the lines below them: the island's round corners cut into
    // what's at the ends of its first line.
    expandedLeading: (
      <HStack modifiers={[padding({ leading: islandInset })]}>
        {renderLabel(islandAccent)}
      </HStack>
    ),
    expandedTrailing: (
      <HStack modifiers={[padding({ trailing: islandInset })]}>
        {renderTime()}
      </HStack>
    ),
    expandedBottom: (
      <VStack
        alignment="leading"
        spacing={2}
        modifiers={[
          padding({ horizontal: islandInset }),
          accessibilityElement('combine'),
        ]}
      >
        {renderCourse('title3')}
        {renderLast(false)}
      </VStack>
    ),
    // Where to go before the class: its building over its room, each cut to
    // the width beside the camera. Two islands side by side leave no gap
    // between the room and the timer, so the room keeps one of its own.
    compactLeading:
      before && compactPlaces.length ? (
        <VStack
          alignment="leading"
          spacing={0}
          modifiers={[
            frame({
              maxWidth: limited ? 25 : compactWidth,
              alignment: 'leading',
            }),
          ]}
        >
          {compactPlaces.map(place => (
            <Text
              key={place}
              modifiers={[
                font({ size: limited ? limitedSize : 11, weight: 'semibold' }),
                lineLimit(1),
                minimumScaleFactor(limited ? 0.65 : 0.8),
              ]}
            >
              {place}
            </Text>
          ))}
        </VStack>
      ) : (
        renderIcon(16)
      ),
    compactTrailing: over ? (
      <Text
        modifiers={[
          font(
            limited
              ? { size: 11, weight: 'semibold' }
              : { textStyle: 'footnote', weight: 'semibold' },
          ),
          kit.secondary,
          lineLimit(1),
          ...(limited
            ? [minimumScaleFactor(0.65), frame({ maxWidth: compactWidth })]
            : []),
        ]}
      >
        {label}
      </Text>
    ) : (
      renderTimer(
        [
          font(
            limited
              ? { size: before ? limitedSize : 11, weight: 'semibold' }
              : { textStyle: 'subheadline', weight: 'semibold' },
          ),
          foregroundStyle(islandAccent),
          multilineTextAlignment('trailing'),
          lineLimit(1),
          minimumScaleFactor(limited ? 0.65 : 0.7),
          frame({ maxWidth: compactWidth }),
          ...(limited && before ? [offset({ y: 1 / 3 })] : []),
        ],
        !limited,
      )
    ),
    // Shared with another app: the time left before the class, a ring that
    // fills until it ends, then the icon alone.
    minimal: before ? (
      renderTimer([
        font({ size: 11, weight: 'semibold' }),
        foregroundStyle(islandAccent),
        multilineTextAlignment('center'),
        lineLimit(1),
        minimumScaleFactor(0.6),
      ])
    ) : over ? (
      renderIcon(14)
    ) : (
      <ZStack>
        <ProgressView
          timerInterval={interval}
          countsDown={false}
          modifiers={[
            progressViewStyle('circular'),
            tint(islandAccent),
            // Hides the time iOS writes in the ring, which takes the tint.
            foregroundStyle('transparent'),
          ]}
        />
        {renderIcon(9)}
      </ZStack>
    ),
  };
}

export default createLiveActivity(
  'ClassActivity',
  withWidgetKit(ClassActivity),
);
