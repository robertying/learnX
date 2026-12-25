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
  kerning,
  layoutPriority,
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
 * its room and the time left. Classes that start together have a line each for
 * course and room, above the time left (beside the state on a small Watch).
 * Gray means the class is over.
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
  const classes = props.classes;
  const single = classes.length === 1 ? classes[0] : undefined;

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

  const renderCourse = (
    textStyle: 'title3' | 'headline' | 'footnote',
    courseName: string,
  ) => (
    <Text
      modifiers={[
        font({ textStyle, weight: 'semibold' }),
        ...(over ? [kit.secondary] : []),
        lineLimit(1),
      ]}
    >
      {courseName}
    </Text>
  );

  const renderPlace = (small: boolean, place: string, modifiers: Modifiers) => (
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
        ...modifiers,
      ]}
    >
      {place || ' '}
    </Text>
  );

  // A class of several: its course, which shortens first, and its room, on a
  // small Watch without the building.
  const renderRow = (
    small: boolean,
    c: ClassActivityProps['classes'][number],
    i: number,
  ) => (
    <HStack key={String(i)} alignment="firstTextBaseline" spacing={8}>
      {renderCourse(small ? 'footnote' : 'headline', c.courseName)}
      <Spacer minLength={0} />
      {renderPlace(small, small ? c.room || c.building : c.location, [
        layoutPriority(1),
      ])}
    </HStack>
  );

  const renderCourses = (small: boolean) =>
    single
      ? renderCourse(small ? 'headline' : 'title3', single.courseName)
      : classes.map((c, i) => renderRow(small, c, i));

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
        {/* A short one fits whole beside the timer on a small Watch. */}
        {renderPlace(small, single ? single.location : '', [
          minimumScaleFactor(small ? 0.8 : 1),
        ])}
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
      {small && !single ? (
        // No height for a line of its own for the time left.
        <HStack alignment="firstTextBaseline" spacing={8}>
          {renderLabel(accent)}
          <Spacer minLength={0} />
          {renderTimer([
            font({ textStyle: 'footnote', weight: 'semibold' }),
            multilineTextAlignment('trailing'),
            lineLimit(1),
          ])}
        </HStack>
      ) : (
        // The time is left out where both don't fit, as on a small Watch.
        <kit.ViewThatFits axes="horizontal" modifiers={[]}>
          <HStack alignment="firstTextBaseline" spacing={8}>
            {renderLabel(accent)}
            <Spacer minLength={0} />
            {renderTime()}
          </HStack>
          {renderLabel(accent)}
        </kit.ViewThatFits>
      )}
      {renderCourses(small)}
      {small && !single ? null : renderLast(small)}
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
  // Each once, as two classes can be in one room.
  const rooms = classes
    .map(c => c.room || c.building)
    .filter((room, i, all) => !!room && all.indexOf(room) === i);
  // Two or three islands side by side, landscape and iPhone Duo leave each side
  // of the compact island 24 to 28 points, too few for a building's name or an
  // hour with its minutes and seconds. iOS cuts off what's wider and doesn't
  // tell how many there are, so everything fits the fewest.
  const limited = !!environment.isDynamicIslandLimitedInWidth;
  const compactWidth = limited ? 24 : 52;
  // The room and the timer beside it are the same size there, one that fits
  // without shrinking. iOS draws a timer that may shrink a third of a point
  // too high, so it's moved down for their digits to line up.
  const limitedSize = 8.25;
  // Characters are closer there, so that they shrink less.
  const limitedKerning = limited ? [kerning(-0.5)] : [];
  // Before the class, its building over its room, or the rooms of two classes.
  const compactPlaces = limited
    ? classes.every(c => !!c.room && c.room.length <= 6)
      ? rooms
      : []
    : single
      ? [single.building, single.room].filter(place => !!place)
      : rooms;
  // The camera's height fits two lines.
  const showsPlaces =
    before && compactPlaces.length > 0 && compactPlaces.length <= 2;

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
        {renderCourses(false)}
        {renderLast(false)}
      </VStack>
    ),
    // Where to go before the class, each line cut to the width beside the
    // camera. Three islands side by side leave no gap between the room and the
    // camera, so the room keeps one of its own.
    compactLeading: showsPlaces ? (
      <VStack
        alignment="leading"
        spacing={0}
        modifiers={[
          frame({
            maxWidth: limited ? compactWidth - 1.5 : compactWidth,
            alignment: 'leading',
          }),
        ]}
      >
        {compactPlaces.map(place => (
          <Text
            key={place}
            modifiers={[
              font({ size: limited ? limitedSize : 11, weight: 'semibold' }),
              ...limitedKerning,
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
          ...limitedKerning,
          foregroundStyle(islandAccent),
          multilineTextAlignment('trailing'),
          lineLimit(1),
          minimumScaleFactor(limited ? 0.55 : 0.7),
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
