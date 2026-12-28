import { useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ParamListBase, useIsFocused } from '@react-navigation/native';
import { scheduleOnRN } from 'react-native-worklets';
import ReorderableList, {
  ReorderableListReorderEvent,
} from 'react-native-reorderable-list';
import { Assignment, Course, File, Notice } from 'data/types/state';
import { getSettings, setSetting, useSettings } from 'data/settings';
import useDetailNavigator, { useDetailRoot } from 'hooks/useDetailNavigator';
import useFilterListHeader from 'hooks/useFilterListHeader';
import { scrollInsetBehavior } from 'constants/scrollInsetBehavior';
import useFilterScrollPositions from 'hooks/useFilterScrollPositions';
import useFirstListDrawn from 'hooks/useFirstListDrawn';
import useItemStepping from 'hooks/useItemStepping';
import useRefreshCommand from 'hooks/useRefreshCommand';
import useListSelection from 'hooks/useListSelection';
import { hasGlassHeader } from 'navigation/options';
import type { DetailStackParams, RootStackParams } from 'navigation/types';
import Styles from 'constants/Styles';
import DeviceInfo from 'constants/DeviceInfo';
import {
  buildFilterOptions,
  getListForFilter,
  type FilterSelection,
} from 'helpers/filters';
import {
  moveCourse,
  toggleArchived,
  toggleCourseHidden,
  toggleFavorite,
} from 'services/listActions';
import Empty from './Empty';
import Spinner from './Spinner';
import SyncStatus from './SyncStatus';
import FilterListRow, {
  FilterListRowActions,
  ItemComponentProps,
} from './FilterListRow';
import FlatList from './FlatList';
import RefreshControl from './RefreshControl';
import ListPlaceholder from './ListPlaceholder';
import { playHaptic } from 'services/haptics';
import { useWindowRestoration, useWindowTitle } from 'hooks/useWindow';
import { t } from 'helpers/i18n';
import { isAndroid } from 'helpers/platform';

export type { ItemComponentProps };

// The page an item of each list opens.
const detailScreens: Record<
  FilterListProps<unknown>['type'],
  keyof DetailStackParams
> = {
  notice: 'NoticeDetail',
  assignment: 'AssignmentDetail',
  file: 'FileDetail',
  course: 'CourseDetail',
};

// What a window showing the list without an item open is called.
const listTitles = {
  notice: 'notices',
  assignment: 'assignments',
  file: 'files',
  course: 'courses',
} as const satisfies Record<FilterListProps<unknown>['type'], string>;

export interface FilterListProps<T> {
  type: 'notice' | 'assignment' | 'file' | 'course';
  defaultSelected?: FilterSelection;
  defaultSubtitle?: string;
  unfinished?: T[];
  finished?: T[];
  all: T[];
  unread?: T[];
  fav?: T[];
  archived?: T[];
  hidden: T[];
  itemComponent: React.FC<ItemComponentProps<T>>;
  /** The list screen's navigation, for its header and to open root stacks. */
  navigation: Pick<NativeStackNavigationProp<ParamListBase>, 'setOptions'> &
    Pick<NativeStackNavigationProp<RootStackParams>, 'navigate'>;
  onItemPress?: (item: T) => void;
  refreshing: boolean;
  /**
   * The list has no data yet and its first fetch is running (e.g. a semester
   * just switched to): shows a spinner instead of the "No Content" state.
   */
  loading?: boolean;
  onRefresh?: () => void;
}

const FilterList = <T extends Notice | Assignment | File | Course>({
  type,
  defaultSelected,
  all,
  unread,
  unfinished,
  finished,
  fav,
  archived,
  hidden,
  itemComponent: Component,
  navigation,
  onItemPress,
  defaultSubtitle,
  refreshing,
  loading = false,
  onRefresh,
}: FilterListProps<T>) => {
  const detailNavigator = useDetailNavigator();
  // The item open beside the list, which its row shows as selected.
  const detailRoot = useDetailRoot();
  const openedId =
    detailRoot?.name === detailScreens[type] ? detailRoot.id : undefined;
  // The window comes back to this list and item after an over-the-air reload,
  // and after the system ended the app in the background.
  useWindowRestoration({ type, id: openedId });
  const opened = openedId
    ? [all, hidden, archived ?? []].flat().find(item => item.id === openedId)
    : undefined;
  useWindowTitle(
    (opened && ('title' in opened ? opened.title : opened.name)) ||
      t(listTitles[type]),
  );

  // Only this tab's selection, so changing another tab's filter does not
  // re-render this list
  const filterSelected = useSettings(
    settings => settings.tabFilterSelections[type] ?? defaultSelected ?? 'all',
  );

  const data = getListForFilter(filterSelected, {
    all,
    unread,
    unfinished,
    finished,
    fav,
    archived,
    hidden,
  });
  const isCourse = type === 'course';
  const { listRef, onScroll } = useFilterScrollPositions<FilterSelection, T>(
    filterSelected,
    { underHeader: hasGlassHeader },
  );

  const options = buildFilterOptions({
    unfinishedCount: unfinished?.length,
    allCount: all.length,
    unreadCount: unread?.length,
    favCount: fav?.length,
    archivedCount: archived?.length,
    hiddenCount: hidden.length,
  });

  const favIdSet = new Set(fav?.map(i => i.id));
  const archivedIdSet = new Set(archived?.map(i => i.id));
  const hiddenIdSet = new Set(hidden.map(i => i.id));

  const [reorderMode, setReorderMode] = useState(false);
  const {
    selectionMode,
    selection,
    checkedIdsRef,
    selectedCount,
    toggleSelectionMode,
    checkAll,
    setChecked,
  } = useListSelection(data);

  const handleFilterSelect = (selected: FilterSelection) => {
    setSetting('tabFilterSelections', {
      ...getSettings().tabFilterSelections,
      [type]: selected,
    });
  };

  const handleReorder = () => {
    setReorderMode(v => !v);
  };

  const getCourseIds = () => data.map(i => i.id);

  const handleReorderDone = ({ from, to }: ReorderableListReorderEvent) =>
    moveCourse(getCourseIds(), from, to);

  const handleMove = (id: string, offset: -1 | 1) => {
    const from = data.findIndex(i => i.id === id);
    if (from !== -1) {
      moveCourse(getCourseIds(), from, from + offset);
    }
  };

  const handleDragStart = () => {
    'worklet';
    scheduleOnRN(playHaptic, 'dragStart');
  };

  const handleDragChange = () => {
    'worklet';
    scheduleOnRN(playHaptic, 'dragTick');
  };

  const handleSelect = () => {
    toggleSelectionMode();
  };

  // Only courses can be hidden, and only the other lists favorite and
  // archive (helpers/cardActions).
  const bookmarkType = type === 'course' ? undefined : type;

  const handleFav = (item: T, isFav: boolean) => {
    if (bookmarkType) {
      toggleFavorite(bookmarkType, item.id, isFav);
    }
  };

  const handleArchive = (isArchived: boolean, itemIds: string[]) => {
    if (itemIds.length === 0) {
      return;
    }
    if (bookmarkType) {
      toggleArchived(bookmarkType, itemIds, isArchived);
    }
    if (selectionMode) {
      handleSelect();
    }
  };

  const handleArchiveSelected = () =>
    handleArchive(filterSelected === 'archived', checkedIdsRef.current);

  const handleHide = (isHidden: boolean, id: string) =>
    toggleCourseHidden(id, isHidden);

  // Every course's CourseX, not the open item's, so over the whole window
  // (a course's own opens beside it, from Course detail).
  const handleNavigateCourseX = () => navigation.navigate('CourseXStack');

  useFilterListHeader({
    navigation,
    type,
    defaultSubtitle,
    filterSelected,
    reorderMode,
    selectionMode,
    selectedCount,
    refreshing,
    onRefresh,
    filterOptions: options,
    onFilterSelect: handleFilterSelect,
    onReorder: handleReorder,
    onSelect: handleSelect,
    onCheckAll: checkAll,
    onArchiveSelected: handleArchiveSelected,
    onCourseX: handleNavigateCourseX,
  });

  // Rows get one actions object that never changes, and call the latest
  // handlers through it, so a new onItemPress from the screen or a toggled
  // selection does not re-render every row.
  const rowHandlers: FilterListRowActions<T> = {
    press: item => onItemPress?.(item),
    check: setChecked,
    fav: handleFav,
    archive: (id, isArchived) => handleArchive(isArchived, [id]),
    hide: (id, isHidden) => handleHide(isHidden, id),
    move: handleMove,
  };
  // Menu bar commands and their shortcuts on iPad and Mac, for the list on
  // screen. Every tab's list stays mounted.
  const isFocused = useIsFocused();
  useFirstListDrawn(isFocused && !loading);
  const commandsEnabled = isFocused && !selectionMode && !reorderMode;
  useRefreshCommand(
    { refreshing, onRefresh: () => onRefresh?.() },
    commandsEnabled,
  );
  // Steps through the list from the item open beside it in the split view.
  useItemStepping(
    data.length,
    data.findIndex(i => i.id === openedId),
    index => rowHandlers.press(data[index]),
    commandsEnabled && !!detailNavigator,
  );

  const rowHandlersRef = useRef(rowHandlers);
  useLayoutEffect(() => {
    rowHandlersRef.current = rowHandlers;
  });
  const [rowActions] = useState<FilterListRowActions<T>>(() => ({
    press: item => rowHandlersRef.current.press(item),
    check: (id, checked) => rowHandlersRef.current.check(id, checked),
    fav: (item, isFav) => rowHandlersRef.current.fav(item, isFav),
    archive: (id, isArchived) => rowHandlersRef.current.archive(id, isArchived),
    hide: (id, isHidden) => rowHandlersRef.current.hide(id, isHidden),
    move: (id, offset) => rowHandlersRef.current.move(id, offset),
  }));

  const renderItem = ({ item, index }: { item: T; index: number }) => (
    <FilterListRow
      data={item}
      component={Component}
      actions={rowActions}
      isCourse={isCourse}
      selectionMode={selectionMode}
      reorderMode={reorderMode}
      checked={!!selection[item.id]}
      opened={item.id === openedId}
      fav={favIdSet.has(item.id)}
      archived={archivedIdSet.has(item.id)}
      hidden={hiddenIdSet.has(item.id)}
      canMoveUp={reorderMode && index > 0}
      canMoveDown={reorderMode && index < data.length - 1}
      last={index === data.length - 1}
    />
  );

  const pullToRefresh = !selectionMode && !reorderMode;
  const listProps = {
    style: { height: '100%' as const },
    contentInsetAdjustmentBehavior: scrollInsetBehavior,
    data,
    // In the list, so that the list is the screen's first scroll view: iOS
    // collapses the large title as it scrolls.
    ListHeaderComponent: <SyncStatus />,
    renderItem,
    keyExtractor: (item: T) => item.id,
    // No pull to refresh while selecting or reordering (a pull would start a
    // drag in reorder mode), nor on the Mac, which has no pull. Android keeps
    // the control and turns it off: its scroll view sits inside the control,
    // so taking the control away would mount a new scroll view at the top
    // under rows laid out for where the list was scrolled to.
    refreshControl: DeviceInfo.isMac() ? undefined : isAndroid() ? (
      <RefreshControl
        enabled={pullToRefresh}
        refreshing={refreshing}
        onRefresh={onRefresh}
      />
    ) : pullToRefresh ? (
      <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
    ) : undefined,
  };

  return (
    <View style={Styles.flex1}>
      {isCourse ? (
        <ReorderableList
          key={`${filterSelected}-${reorderMode}`}
          {...listProps}
          dragEnabled={reorderMode}
          // Only reorder mode drags. Outside it the list's pan would still
          // activate on a long press and cancel the card's own, so Android's
          // card menu wouldn't open on Courses.
          panEnabled={reorderMode}
          panActivateAfterLongPress={520}
          onReorder={handleReorderDone}
          onDragStart={handleDragStart}
          onIndexChange={handleDragChange}
        />
      ) : (
        // Kept as the filter changes, each filter at its own position
        // (`useFilterScrollPositions`); the course list starts over.
        <FlatList
          ref={listRef}
          onScroll={onScroll}
          scrollToOverflowEnabled={hasGlassHeader}
          {...listProps}
        />
      )}
      {data.length ? null : (
        <ListPlaceholder>
          {loading ? <Spinner /> : <Empty type={type} />}
        </ListPlaceholder>
      )}
    </View>
  );
};

export default FilterList;
