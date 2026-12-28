import { useContext, useRef } from 'react';
import {
  NavigationContainer,
  NavigationContainerRef,
  NavigationIndependentTree,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { t } from 'helpers/i18n';
import { trackScreen } from 'services/crashReporting';
import { reportDetailReady, reportDetailState } from 'hooks/useDetailNavigator';
import { DOCUMENT_TITLE, DetailPane } from 'hooks/useWindow';
import {
  DetailNavigationContainerRef,
  DetailStackParams,
  ExtraParams,
} from './types';
import AssignmentSubmission from 'screens/AssignmentSubmission';
import CourseInformation from 'screens/CourseInformation';
import CourseX from 'screens/CourseX';
import StatusView from 'components/StatusView';
import SafeArea from 'components/SafeArea';
import NativeSplitViewProvider from './NativeSplitView';
import { SplitViewContext } from './SplitView';
import { buildHeaderButtons } from './headerButtons';
import DeviceInfo from 'constants/DeviceInfo';
import { useNavigationTheme } from 'theme';
import { nativeSplit } from './layout';
import {
  getDetailScreenOptions,
  getTitleOptions,
  stackScreenOptions,
} from './options';
import { renderScreenLayout } from './screenLayout';
import {
  allItemDetails,
  renderItemDetails,
  renderSettingDetails,
  renderTodayDetails,
} from './stacks';

const DetailNavigator = createNativeStackNavigator<DetailStackParams>();

// The detail column extends underneath the primary one. Nothing is open in
// it yet: the empty state's text alone, saying so.
const EmptyDetail = () => (
  <SafeArea>
    <StatusView title={t('noSelection')} />
  </SafeArea>
);

export const DetailStack = () => {
  const { showList } = useContext(SplitViewContext);

  return (
    <DetailNavigator.Navigator
      screenLayout={renderScreenLayout}
      // Has to be in place when the screen mounts; set from the screen itself, it
      // races the native transition.
      screenOptions={({ route, navigation }) => ({
        ...stackScreenOptions,
        animation: (route.params as ExtraParams | undefined)?.disableAnimation
          ? 'none'
          : undefined,
        // Where a plain split view has its button to show the list: at the
        // start of the first screen's header. Later screens have a back button
        // there.
        ...(showList &&
          navigation.getState().routes[0]?.key === route.key &&
          buildHeaderButtons('left', [
            {
              id: 'showList',
              label: t('showSidebar'),
              icon: 'showList',
              onPress: showList,
              testID: 'show-list',
            },
          ])),
      })}
    >
      <DetailNavigator.Screen
        name="EmptyDetail"
        component={EmptyDetail}
        options={{
          ...getTitleOptions(''),
          headerShown: !nativeSplit || DeviceInfo.isIPad(),
        }}
      />
      {renderTodayDetails()}
      {renderItemDetails(allItemDetails)}
      <DetailNavigator.Screen
        name="AssignmentSubmission"
        component={AssignmentSubmission}
        options={getDetailScreenOptions()}
      />
      <DetailNavigator.Screen
        name="CourseInformation"
        component={CourseInformation}
        options={getDetailScreenOptions(t('courseInformation'))}
      />
      <DetailNavigator.Screen
        name="CourseX"
        component={CourseX}
        options={getDetailScreenOptions(t('courseX'))}
      />
      {renderSettingDetails()}
    </DetailNavigator.Navigator>
  );
};

/** A split view's detail stack, in a navigation container of its own. */
export const DetailContainer: React.FC<{
  navigationContainerRef: DetailNavigationContainerRef;
}> = ({ navigationContainerRef }) => {
  const theme = useNavigationTheme();

  return (
    <DetailPane>
      <NavigationIndependentTree>
        <NavigationContainer
          ref={navigationContainerRef}
          theme={theme}
          documentTitle={DOCUMENT_TITLE}
          onReady={() => {
            reportDetailState(
              navigationContainerRef,
              navigationContainerRef.current?.getRootState(),
            );
            reportDetailReady();
          }}
          onStateChange={state => {
            reportDetailState(navigationContainerRef, state);
            trackScreen(state);
          }}
        >
          <DetailStack />
        </NavigationContainer>
      </NavigationIndependentTree>
    </DetailPane>
  );
};

export const renderDetailContainer = (ref: DetailNavigationContainerRef) => (
  <DetailContainer navigationContainerRef={ref} />
);

/** A tab of the native split view, with a detail pane of its own. */
export const TabSplit: React.FC<React.PropsWithChildren> = ({ children }) => {
  const detailNavigationContainerRef =
    useRef<NavigationContainerRef<DetailStackParams>>(null);

  return (
    <NativeSplitViewProvider
      detailNavigationContainerRef={detailNavigationContainerRef}
    >
      {children}
      <DetailContainer navigationContainerRef={detailNavigationContainerRef} />
    </NativeSplitViewProvider>
  );
};
