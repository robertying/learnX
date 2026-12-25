import CourseItemList, { refreshList } from 'components/CourseItemList';
import FileCard, { type FileCardProps } from 'components/FileCard';
import NotFound from 'components/NotFound';
import SafeArea from 'components/SafeArea';
import { useFiles, useRefreshCourseFiles } from 'data/content';
import { useCourse } from 'data/queries';
import type { File } from 'data/types/state';
import {
  filterFilesByCategory,
  getFileCategoryHeader,
} from 'helpers/fileCategories';
import useHeaderButtons from 'hooks/useHeaderButtons';
import useHeaderTitle from 'hooks/useHeaderTitle';
import usePullToRefresh from 'hooks/usePullToRefresh';
import useRefreshCommand from 'hooks/useRefreshCommand';
import { useItemRestoration, useWindowTitle } from 'hooks/useWindow';
import type {
  CourseDetailParamList,
  MainStackScreenProps,
} from 'navigation/types';

type Props = MainStackScreenProps<CourseDetailParamList, 'CourseFileCategory'>;

/** The files in one of a course's categories, or those with none. */
const CourseFileCategory: React.FC<Props> = ({ navigation, route }) => {
  const { id, categoryId } = route.params;
  const course = useCourse(id);
  const files = filterFilesByCategory(
    useFiles().files.filter(file => file.courseId === id),
    categoryId,
  );

  const [title, subtitle] = getFileCategoryHeader(
    course?.name,
    categoryId,
    files[0]?.category,
  );
  useHeaderTitle(navigation, title, subtitle);
  useWindowTitle(title);
  // The window comes back at the course, which has no link to a category.
  useItemRestoration({ type: 'course', id });

  if (!course || !files.length) {
    return <NotFound />;
  }

  return (
    <CategoryFileList courseId={id} files={files} navigation={navigation} />
  );
};

const CategoryFileList: React.FC<{
  courseId: string;
  files: File[];
  navigation: Props['navigation'];
}> = ({ courseId, files, navigation }) => {
  const refresh = useRefreshCourseFiles(courseId);
  const { refreshing, onRefresh } = usePullToRefresh(() =>
    refreshList(refresh),
  );
  const refreshButton = useRefreshCommand({
    refreshing: refreshing || refresh.isPending,
    onRefresh,
  });
  useHeaderButtons(navigation, 'right', [refreshButton]);

  return (
    <SafeArea testID="course-file-category" collapsable={false}>
      <CourseItemList
        data={files}
        card={CategoryFileCard}
        detailScreen="FileDetail"
        type="file"
        refresh={refresh}
      />
    </SafeArea>
  );
};

/** The page's title already names the category. */
const CategoryFileCard: React.FC<FileCardProps> = props => (
  <FileCard {...props} hideCategory />
);

export default CourseFileCategory;
