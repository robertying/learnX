import { View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Empty from 'components/Empty';
import FlatList from 'components/FlatList';
import ListPlaceholder from 'components/ListPlaceholder';
import { scrollInsetBehavior } from 'constants/scrollInsetBehavior';
import Styles from 'constants/Styles';
import type { Assignment, File, Notice } from 'data/types/state';
import { useUserData, type BookmarkType } from 'data/userData';
import usePullToRefresh from 'hooks/usePullToRefresh';
import type {
  CourseDetailParamList,
  MainStackNavigationProp,
} from 'navigation/types';
import { toggleArchived, toggleFavorite } from 'services/listActions';

type NavigationProp = MainStackNavigationProp<CourseDetailParamList>;

/** A course's refresh of one list (`useRefreshCourseNotices`, …). */
interface CourseRefresh {
  isPending: boolean;
  mutateAsync: () => Promise<unknown>;
}

/** Refreshes a course's list for `usePullToRefresh`, which says if it fails. */
export const refreshList = (refresh: CourseRefresh) =>
  refresh.mutateAsync().then(
    () => ({ isError: false }),
    () => ({ isError: true }),
  );

interface CourseItemListProps<T extends Notice | Assignment | File> {
  data: T[];
  card: React.FC<{
    data: T;
    fav?: boolean;
    onToggleFav?: () => void;
    archived?: boolean;
    onToggleArchived?: () => void;
    hideCourseName?: boolean;
    markArchived?: boolean;
    onPress?: () => void;
    last?: boolean;
  }>;
  detailScreen: 'NoticeDetail' | 'AssignmentDetail' | 'FileDetail';
  /** What the list holds, for its empty state and the cards' actions. */
  type: BookmarkType;
  /** The course's refresh of this list (`useRefreshCourseNotices`, …). */
  refresh: CourseRefresh;
  /** What scrolls with the items above them. */
  header?: React.ReactElement;
  /** The height of the tabs floating over the top of the list, if any. */
  topInset?: number;
}

/** A list of a course's notices, assignments, or files. */
const CourseItemList = <T extends Notice | Assignment | File>({
  data,
  card: Card,
  detailScreen,
  type,
  refresh,
  header,
  topInset = 0,
}: CourseItemListProps<T>) => {
  const navigation = useNavigation<NavigationProp>();
  // Every item of the course, archived ones too, which their cards show as
  // such (Unarchive in their actions).
  const archivedIds = useUserData(userData => userData.archived[type]);
  const archivedSet = new Set(archivedIds);

  // Logs in again when logged out, as the app's other lists do.
  const pullToRefresh = usePullToRefresh(() => refreshList(refresh));

  return (
    <View style={Styles.flex1}>
      <FlatList
        data={data}
        ListHeaderComponent={header}
        renderItem={({ item, index }) => (
          <Card
            data={item}
            last={index === data.length - 1}
            fav={!!item.isFavorite}
            onToggleFav={() => toggleFavorite(type, item.id, !!item.isFavorite)}
            archived={archivedSet.has(item.id)}
            onToggleArchived={() =>
              toggleArchived(type, [item.id], archivedSet.has(item.id))
            }
            hideCourseName
            markArchived
            onPress={() => navigation.push(detailScreen, { id: item.id })}
          />
        )}
        keyExtractor={item => item.id}
        refreshing={pullToRefresh.refreshing}
        onRefresh={pullToRefresh.onRefresh}
        contentInsetAdjustmentBehavior={scrollInsetBehavior}
        contentInset={{ top: topInset }}
        // Starts at the top of its inset. React Native reuses scroll views,
        // and one that showed a list before keeps the offset it was given
        // (none: zero), which UIKit then moves by the header's height only,
        // so a list opened after a tab switch sat under the tabs.
        contentOffset={{ x: 0, y: -topInset }}
        scrollIndicatorInsets={{ top: topInset }}
      />
      {data.length ? null : (
        <ListPlaceholder>
          <Empty type={type} />
        </ListPlaceholder>
      )}
    </View>
  );
};

export default CourseItemList;
