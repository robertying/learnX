import { Form, FormLink, FormScreen, FormSection } from 'components/Form';
import ItemRow from 'components/ItemRow';
import NotFound from 'components/NotFound';
import { useCourse } from 'data/queries';
import { buildClassPlaces } from 'helpers/classPlaces';
import { t } from 'helpers/i18n';
import { showsBeijingTime } from 'helpers/serverTime';
import { useMinute } from 'hooks/useClock';
import useDetailNavigator from 'hooks/useDetailNavigator';
import {
  CourseInformationParamList,
  MainStackScreenProps,
} from 'navigation/types';

type Props = MainStackScreenProps<
  CourseInformationParamList,
  'CourseInformation'
>;

/**
 * When and where a course meets, and its page on courseX: over the course, in
 * a sheet on phones, and pushed beside the list in a split view.
 */
const CourseInformation: React.FC<Props> = ({ navigation, route }) => {
  const { id } = route.params;
  const course = useCourse(id);
  const detailNavigator = useDetailNavigator();
  const now = useMinute();

  if (!course) {
    return <NotFound />;
  }

  const places = buildClassPlaces(course.timeAndLocation);

  const handleNavigateCourseX = () => {
    if (detailNavigator) {
      detailNavigator.push('CourseX', { id });
    } else {
      navigation.navigate('CourseXStack', {
        screen: 'CourseX',
        params: { id },
      });
    }
  };

  return (
    <FormScreen>
      <Form partialSheet testID="course-information">
        {places.length > 0 && (
          <FormSection
            title={
              // Class times are Beijing's; a phone elsewhere says so.
              showsBeijingTime(now)
                ? t('classTimesAndLocations')
                : `${t('classTimesAndLocations')} · ${t('beijingTime')}`
            }
          >
            {places.map(({ location, times }) => (
              <ItemRow
                key={location}
                icon={location ? 'location' : 'calendar'}
                title={location || times.join('\n')}
                subtitle={location ? times.join('\n') : undefined}
                testID="class-place"
              />
            ))}
          </FormSection>
        )}
        <FormSection>
          <FormLink
            title={t('courseX')}
            onPress={handleNavigateCourseX}
            testID="course-information-courseX"
          />
        </FormSection>
      </Form>
    </FormScreen>
  );
};

export default CourseInformation;
