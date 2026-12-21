import { PropsWithChildren, useEffect, useRef, useState } from 'react';
import {
  AccessibilityActionEvent,
  GestureResponderEvent,
  View,
  StyleSheet,
} from 'react-native';
import { SharedValue, useSharedValue } from 'react-native-reanimated';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import DeviceInfo from 'constants/DeviceInfo';
import { useSettings } from 'data/settings';
import {
  CardAction,
  buildCardActions,
  findSwipeAction,
} from 'helpers/cardActions';
import { getCardMenuAnchor } from 'helpers/cardMenuAnchor';
import { t } from 'helpers/i18n';
import { systemIcons } from 'helpers/systemIcons';
import useBackSwipeEdge, { backSwipeEdgeWidth } from 'hooks/useBackSwipeEdge';
import useCardSwipe from 'hooks/useCardSwipe';
import CardMenu from './CardMenu';
import CardSwipeAction, {
  CardSwipeActionPlaceholder,
  SwipeSide,
} from './CardSwipeAction';
import Touchable, { rowHighlight } from './Touchable';
import SelectionMark from './SelectionMark';
import SystemIcon from './SystemIcon';
import { useTheme } from 'theme';
import { ContextMenuView } from 'modules/menus';
import type { SFSymbol } from 'sf-symbols-typescript';
import { playHaptic } from 'services/haptics';
import { canOpenWindows, openWindow } from 'services/windows';
import { isApple, isElectron } from 'helpers/platform';

// A long press (or a pointer's right-click) shows the actions in a menu: the
// system context menu on iOS, iPadOS and Mac, a Material dropdown on Android,
// and a native menu in the Electron app (right-click, with hover buttons in
// place of swipes).
const contextMenuSupported = isApple() || isElectron();
// How long Android's menu stays mounted after it closes: longer than Material
// 3's menu exit animation (75 ms in Compose).
const MENU_CLOSE_MS = 300;
// The window's menus offer the moves in reorder mode where there's a pointer
// (the Mac, Windows); a long press drags on iPhone and iPad.
const pointerMoves = DeviceInfo.isMac() || isElectron();

// "Open in New Window" on iPad and Mac, first in the menu as in Mail and
// Files. Only Apple's menus have it, so its symbol isn't in `systemIcons`.
const openInNewWindowKey = 'openInNewWindow';
const newWindowSymbol: SFSymbol = 'macwindow.badge.plus';

export interface CardWrapperProps {
  fav?: boolean;
  /** Favorites the item, or removes it from favorites when `fav`. */
  onToggleFav?: () => void;
  archived?: boolean;
  /** Archives the item, or restores it when `archived`. */
  onToggleArchived?: () => void;
  hidden?: boolean;
  /** Hides the course, or shows it again when `hidden`. Only courses hide. */
  onToggleHidden?: () => void;
  onPress?: () => void;
  selectionMode?: boolean;
  reorderMode?: boolean;
  /** Starts dragging the card; set only inside a reorderable list. */
  onDrag?: () => void;
  /**
   * Moves the card one place up or down in reorder mode: the way to reorder
   * without dragging (VoiceOver, TalkBack, Switch Control, keyboards).
   */
  onMove?: (offset: -1 | 1) => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  /** What screen readers say for the card, in place of its texts in order. */
  accessibilityLabel?: string;
  /** Finds the card in tests, e.g. the first `notice-card` in a live E2E run. */
  testID?: string;
  checked?: boolean;
  onCheck?: (checked: boolean) => void;
  /**
   * The item open in the detail pane beside the list: the row stays filled,
   * as a selected table cell or Material's selected list item.
   */
  opened?: boolean;
  /**
   * No swipe, menu or accessibility actions, for a card that only opens (as
   * in search results). Selection and reorder mode turn them off too.
   */
  actionsDisabled?: boolean;
  /**
   * The last row of its list or section: no separator under it, which would
   * otherwise sit on the tab bar or the next section's header.
   */
  last?: boolean;
  /**
   * The learnx:// link of the card's item, which the menu's "Open in New
   * Window" opens (iPad and Mac).
   */
  link?: string;
}

const CardWrapper: React.FC<PropsWithChildren<CardWrapperProps>> = ({
  fav,
  onToggleFav,
  archived,
  onToggleArchived,
  onToggleHidden,
  hidden,
  onPress,
  children,
  selectionMode,
  reorderMode,
  onDrag,
  onMove,
  canMoveUp,
  canMoveDown,
  accessibilityLabel,
  testID,
  checked,
  onCheck,
  opened,
  actionsDisabled,
  last,
  link,
}) => {
  const theme = useTheme();
  const swipeSettings = useSettings(settings => settings.swipeActions);
  const backSwipeEdge = useBackSwipeEdge();

  const [menuVisible, setMenuVisible] = useState(false);
  // Android's menu is a Compose view: mounted on a long press, not with every
  // row, and unmounted once it has closed: left mounted, its host takes the
  // card's touches where the menu opened, so the card's next taps and long
  // presses there would do nothing.
  const [menuMounted, setMenuMounted] = useState(false);
  useEffect(() => {
    if (menuVisible || !menuMounted) {
      return;
    }
    // After the menu's closing animation.
    const timer = setTimeout(() => setMenuMounted(false), MENU_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [menuVisible, menuMounted]);
  const [menuAnchor, setMenuAnchor] = useState<{ x: number; y: number }>();
  // The card's box, which the menu is placed in (`getCardMenuAnchor`).
  const menuBoxRef = useRef<React.ComponentRef<typeof View>>(null);

  const actions = buildCardActions({
    fav,
    archived,
    hidden,
    canHide: !!onToggleHidden,
  });
  const actionsEnabled = !actionsDisabled && !selectionMode && !reorderMode;
  // One action each way, as chosen in Settings › Swipe Actions. None with a
  // mouse (Electron), which has the menu and hover buttons instead: the
  // swipe's buttons would sit hidden in the page, still reached by Tab.
  const swipeActions: Record<SwipeSide, CardAction | undefined> = isElectron()
    ? { leading: undefined, trailing: undefined }
    : {
        leading: findSwipeAction(actions, swipeSettings.right),
        trailing: findSwipeAction(actions, swipeSettings.left),
      };
  const rowWidth = useSharedValue(0);
  // The swipe actions mount when a finger first touches the card, or a swipe
  // starts without one (a trackpad), not with every row: a list draws a
  // screenful of cards at once, and each action is animated styles, a
  // reaction and native views. A plain view stands in until then.
  const [swipeArmed, setSwipeArmed] = useState(false);
  const armSwipe = () => setSwipeArmed(true);
  const moveActions =
    reorderMode && onMove
      ? [
          ...(canMoveUp
            ? [
                {
                  key: 'moveUp',
                  label: t('moveUp'),
                  systemImage: systemIcons.moveUp.ios,
                  offset: -1 as const,
                },
              ]
            : []),
          ...(canMoveDown
            ? [
                {
                  key: 'moveDown',
                  label: t('moveDown'),
                  systemImage: systemIcons.moveDown.ios,
                  offset: 1 as const,
                },
              ]
            : []),
        ]
      : [];

  const runAction = (action: CardAction) => {
    switch (action.key) {
      case 'fav':
        onToggleFav?.();
        break;
      case 'archive':
        onToggleArchived?.();
        break;
      case 'hide':
        onToggleHidden?.();
        break;
    }
  };

  const runMove = (key: string) => {
    const move = moveActions.find(m => m.key === key);
    if (move) {
      onMove?.(move.offset);
      return true;
    }
    return false;
  };

  const handleAccessibilityAction = ({
    nativeEvent,
  }: AccessibilityActionEvent) => {
    if (runMove(nativeEvent.actionName)) {
      return;
    }
    const action = actions.find(a => a.key === nativeEvent.actionName);
    if (action && actionsEnabled) {
      runAction(action);
    }
  };

  const handleContextMenuAction = ({
    nativeEvent,
  }: {
    nativeEvent: { key: string };
  }) => {
    if (runMove(nativeEvent.key)) {
      return;
    }
    if (nativeEvent.key === openInNewWindowKey && link) {
      openWindow(link);
      return;
    }
    const action = actions.find(a => a.key === nativeEvent.key);
    if (action) {
      runAction(action);
    }
  };

  // Also on cards that only open (search results), not while selecting or
  // reordering.
  const windowActions =
    link && !selectionMode && !reorderMode && canOpenWindows()
      ? [
          {
            key: openInNewWindowKey,
            title: t('openInNewWindow'),
            systemImage: newWindowSymbol,
          },
        ]
      : [];

  const runSwipe = (side: SwipeSide) => {
    const action = swipeActions[side];
    if (action) {
      runAction(action);
    }
  };

  const {
    snapRef,
    onArmedChange,
    onActionPress,
    onStartDrag,
    onWillOpen,
    onOpen,
    onWillClose,
    interceptPress,
  } = useCardSwipe({ selectionMode, reorderMode, onSwipe: runSwipe });

  const handleCheck = () => {
    onCheck?.(!checked);
  };

  const closeMenu = () => setMenuVisible(false);

  const handleMenuAction = (action: CardAction) => {
    closeMenu();
    runAction(action);
  };

  if ((selectionMode || reorderMode) && menuVisible) {
    setMenuVisible(false);
  }

  const renderSwipeAction =
    (side: SwipeSide) =>
    (_progress: SharedValue<number>, translation: SharedValue<number>) => {
      const action = swipeActions[side];
      if (!action) {
        return null;
      }
      return swipeArmed ? (
        <CardSwipeAction
          side={side}
          action={action}
          translation={translation}
          rowWidth={rowWidth}
          onArmedChange={armed => onArmedChange(side, armed)}
          onPress={() => onActionPress(side)}
        />
      ) : (
        <CardSwipeActionPlaceholder action={action} />
      );
    };

  const handlePress = () => {
    if (menuVisible) {
      closeMenu();
      return;
    }
    if (interceptPress()) {
      return;
    }
    onPress?.();
  };

  const handleLongPress = (event?: GestureResponderEvent) => {
    if (reorderMode) {
      onDrag?.();
    } else if (actionsEnabled && !contextMenuSupported) {
      playHaptic('longPress');
      setMenuAnchor(
        getCardMenuAnchor(
          event?.nativeEvent,
          menuBoxRef.current?.getBoundingClientRect?.(),
        ),
      );
      setMenuMounted(true);
      setMenuVisible(true);
    }
  };

  const press = reorderMode
    ? undefined
    : selectionMode
      ? handleCheck
      : handlePress;

  const touchable = (
    <Touchable
      type="highlight"
      style={{
        // Selected as a pressed row on iOS and Mac; Material's selected list
        // item on Android.
        backgroundColor: opened
          ? (rowHighlight ?? theme.colors.secondaryContainer)
          : theme.colors.surface,
      }}
      onPress={press}
      onPressIn={swipeArmed ? undefined : armSwipe}
      onLongPress={handleLongPress}
      onLayout={({ nativeEvent }) => rowWidth.set(nativeEvent.layout.width)}
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={
        selectionMode ? 'checkbox' : reorderMode ? undefined : 'button'
      }
      accessibilityState={
        selectionMode
          ? { checked: !!checked }
          : opened
            ? { selected: true }
            : undefined
      }
      // Swipe, long press and drag aren't reachable with VoiceOver or TalkBack.
      accessibilityActions={
        actionsEnabled
          ? actions.map(a => ({ name: a.key, label: a.label }))
          : moveActions.length
            ? moveActions.map(m => ({ name: m.key, label: m.label }))
            : undefined
      }
      onAccessibilityAction={handleAccessibilityAction}
    >
      <View style={styles.root}>
        {selectionMode && (
          <View style={styles.checkbox}>
            <SelectionMark checked={!!checked} />
          </View>
        )}
        {reorderMode && (
          <SystemIcon
            testID="reorder-handle"
            style={styles.checkbox}
            name="dragHandle"
            size={20}
            color={theme.colors.onSurface}
          />
        )}
        {children}
        {isApple() && !last ? (
          <View
            testID="card-separator"
            style={[
              styles.separator,
              { backgroundColor: theme.colors.outlineVariant },
            ]}
          />
        ) : null}
      </View>
    </Touchable>
  );

  const content = contextMenuSupported ? (
    <ContextMenuView
      actions={[
        ...windowActions,
        ...(actionsEnabled
          ? actions.map(a => ({
              key: a.key,
              title: a.label,
              systemImage: systemIcons[a.icon].ios,
            }))
          : // A long press drags in reorder mode on iPhone and iPad, so only
            // the right-click menu (Mac, Windows) offers the moves.
            pointerMoves
            ? moveActions.map(m => ({
                key: m.key,
                title: m.label,
                systemImage: m.systemImage,
              }))
            : []),
      ]}
      onAction={handleContextMenuAction}
      // A keyboard moves between cards with the arrow keys and opens (or
      // checks) one with Return, as in Mail (Mac, iPad with a keyboard).
      keyboardFocusable={!!press}
      onPrimaryAction={press}
    >
      {touchable}
    </ContextMenuView>
  ) : (
    <View ref={menuBoxRef} collapsable={false}>
      {touchable}
      {menuMounted ? (
        <CardMenu
          visible={menuVisible}
          actions={actions}
          onAction={handleMenuAction}
          onDismiss={closeMenu}
          anchor={menuAnchor}
        />
      ) : null}
    </View>
  );

  return (
    <ReanimatedSwipeable
      ref={snapRef}
      containerStyle={{ backgroundColor: theme.colors.surface }}
      childrenContainerStyle={{ backgroundColor: theme.colors.surface }}
      renderLeftActions={
        swipeActions.leading ? renderSwipeAction('leading') : undefined
      }
      renderRightActions={
        swipeActions.trailing ? renderSwipeAction('trailing') : undefined
      }
      // The card follows the finger past the button (iOS), as far as the
      // full-swipe point and beyond.
      overshootLeft={isApple()}
      overshootRight={isApple()}
      enabled={
        actionsEnabled && !!(swipeActions.leading || swipeActions.trailing)
      }
      // A swipe that starts at the screen's edge goes back, not to the card.
      hitSlop={backSwipeEdge ? { left: -backSwipeEdgeWidth } : undefined}
      onSwipeableOpenStartDrag={() => {
        armSwipe();
        onStartDrag();
      }}
      onSwipeableWillOpen={onWillOpen}
      onSwipeableOpen={onOpen}
      onSwipeableWillClose={onWillClose}
    >
      {content}
    </ReanimatedSwipeable>
  );
};

const styles = StyleSheet.create({
  root: {
    paddingHorizontal: 16,
    // The Mac's smaller text in rows as tall as its Form rows (`Form`).
    paddingVertical: DeviceInfo.isMac() ? 10 : 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkbox: {
    marginRight: 8,
  },
  // An inset hairline between rows, as in iOS and Mac lists.
  separator: {
    position: 'absolute',
    left: 16,
    right: 0,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
});

export default CardWrapper;
