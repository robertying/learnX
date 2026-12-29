import type {
  CompositeNavigationProp,
  CompositeScreenProps,
  NavigationContainerRef,
  NavigatorScreenParams,
  ParamListBase,
} from '@react-navigation/native';
import type {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from '@react-navigation/native-stack';
import { DownloadableFile, File } from 'data/types/state';

export interface ExtraParams {
  /** Shows the screen at once, e.g. one the window comes back to. */
  disableAnimation?: boolean;
}

/**
 * Detail screens take the item's id and read the item from the store, so
 * they show the latest data after a refresh.
 */
export type DetailParams = { id: string } & ExtraParams;

/**
 * A file in the store by id, or a notice or assignment attachment that is
 * only known to the screen that opens it.
 */
export type FileDetailParams = (
  | { id: string }
  | { attachment: DownloadableFile & Partial<File> }
) &
  ExtraParams;

/** A course by id, and one of its file categories: missing for the files with none. */
export type FileCategoryParams = DetailParams & { categoryId?: string };

/** The detail screens of items, which several stacks show. */
export type ItemDetailParams = {
  NoticeDetail: DetailParams;
  AssignmentDetail: DetailParams;
  FileDetail: FileDetailParams;
  CourseDetail: DetailParams;
  CourseFileCategory: FileCategoryParams;
};

type ItemDetails<Name extends keyof ItemDetailParams> = Pick<
  ItemDetailParams,
  Name
>;

/**
 * The screens Settings opens. They are pushed without params in a stack, and
 * replace the detail pane without animation in a split.
 */
export type SettingDetailParams = {
  CourseInformationSharing: ExtraParams | undefined;
  CalendarSettings: ExtraParams | undefined;
  /** `closeOnSelect`: the sheet closes once a semester is picked. */
  SemesterSelection: (ExtraParams & { closeOnSelect?: boolean }) | undefined;
  Downloads: ExtraParams | undefined;
  NotificationSettings: ExtraParams | undefined;
  LanguageSettings: ExtraParams | undefined;
  SwipeActions: ExtraParams | undefined;
  Help: ExtraParams | undefined;
  About: ExtraParams | undefined;
  Changelog: ExtraParams | undefined;
  Maintainer: ExtraParams | undefined;
  MockNetwork: ExtraParams | undefined;
  Debug: ExtraParams | undefined;
};

export type NoticeStackParams = { Notices: undefined } & ItemDetails<
  'NoticeDetail' | 'FileDetail'
>;

export type AssignmentStackParams = { Assignments: undefined } & ItemDetails<
  'AssignmentDetail' | 'FileDetail'
>;

export type FileStackParams = { Files: undefined } & ItemDetails<'FileDetail'>;

export type CourseStackParams = { Courses: undefined } & ItemDetailParams;

export type SettingsStackParams = { Settings: undefined } & SettingDetailParams;

/** The screens Today opens besides items: the week's classes. */
export type TodayDetailParams = {
  Schedule: ExtraParams | undefined;
};

/** Today, and on phones the settings, which open from its header. */
export type TodayStackParams = {
  Today: undefined;
} & TodayDetailParams &
  ItemDetailParams &
  SettingsStackParams;

export type MainTabParams = {
  TodayStack: NavigatorScreenParams<TodayStackParams>;
  NoticeStack: NavigatorScreenParams<NoticeStackParams>;
  AssignmentStack: NavigatorScreenParams<AssignmentStackParams>;
  FileStack: NavigatorScreenParams<FileStackParams>;
  CourseStack: NavigatorScreenParams<CourseStackParams>;
  SettingStack: NavigatorScreenParams<SettingsStackParams>;
};

export type LoginStackParams = {
  Welcome: undefined;
  Login: undefined;
  SSO: {
    username: string;
    password: string;
  };
  MockNetwork: undefined;
};

export type WhatsNewStackParams = {
  /**
   * `preview` shows every highlight of this platform, whatever native version
   * this install has.
   */
  WhatsNew: { version: string; preview?: boolean };
  Changelog: undefined;
};

export type CourseInformationStackParams = {
  CourseInformation: { id: string };
};

export type CourseXStackParams = {
  CourseX: { id: string } | undefined;
};

/** The semesters in a sheet, from an item that isn't in the semester shown. */
export type SemesterSelectionStackParams = Pick<
  SettingDetailParams,
  'SemesterSelection'
>;

export type SearchStackParams = {
  Search:
    | {
        query: string;
      }
    | undefined;
} & ItemDetails<'NoticeDetail' | 'AssignmentDetail' | 'FileDetail'>;

export type AssignmentSubmissionStackParams = {
  AssignmentSubmission: { id: string };
} & ItemDetails<'FileDetail'>;

export type DetailStackParams = {
  EmptyDetail: undefined;
  AssignmentSubmission: { id: string };
  CourseInformation: { id: string };
  CourseX: { id: string } | undefined;
} & TodayDetailParams &
  ItemDetailParams &
  SettingDetailParams;

/** The container of a split view's detail stack. */
export type DetailNavigationContainerRef =
  React.RefObject<NavigationContainerRef<DetailStackParams> | null>;

/**
 * `update`: opened on an update for a user who was logged in already, so
 * What's New stays unseen and shows next.
 */
export type SetupParams = { update?: boolean };

export type RootStackParams = {
  MainTab: NavigatorScreenParams<MainTabParams>;
  CourseInformationStack: NavigatorScreenParams<CourseInformationStackParams>;
  CourseXStack: NavigatorScreenParams<CourseXStackParams> | undefined;
  SearchStack: NavigatorScreenParams<SearchStackParams> | undefined;
  SemesterSelectionStack:
    | NavigatorScreenParams<SemesterSelectionStackParams>
    | undefined;
  AssignmentSubmissionStack: NavigatorScreenParams<AssignmentSubmissionStackParams>;
  LoginStack: NavigatorScreenParams<LoginStackParams>;
  Setup: SetupParams | undefined;
  WhatsNewStack: NavigatorScreenParams<WhatsNewStackParams>;
};

/**
 * The root on Android and in the Electron app, where the split view is drawn
 * in JS.
 */
export type AndroidRootStackParams = { Main: undefined } & Omit<
  RootStackParams,
  'MainTab'
>;

/**
 * Navigation for a screen in one of the main tabs' stacks. Besides its own
 * stack, it can open the root stacks (search, CourseX, submission), which
 * `navigate` reaches by bubbling up through the tabs.
 */
export type MainStackNavigationProp<
  ParamList extends ParamListBase,
  RouteName extends keyof ParamList & string = keyof ParamList & string,
> = CompositeNavigationProp<
  NativeStackNavigationProp<ParamList, RouteName>,
  NativeStackNavigationProp<RootStackParams>
>;

export type MainStackScreenProps<
  ParamList extends ParamListBase,
  RouteName extends keyof ParamList & string = keyof ParamList & string,
> = CompositeScreenProps<
  NativeStackScreenProps<ParamList, RouteName>,
  NativeStackScreenProps<RootStackParams>
>;

/**
 * The routes that every one of the given param lists has. A screen that is
 * mounted in several navigators can only navigate to these, and gets the
 * params that any of them may pass.
 */
export type SharedParamList<ParamList extends ParamListBase> = Pick<
  ParamList,
  keyof ParamList
>;

// Screens mounted in several navigators: the stacks of the tabs, the root
// stacks, and the detail stack of the split view.
export type NoticeDetailParamList = SharedParamList<
  | NoticeStackParams
  | CourseStackParams
  | TodayStackParams
  | SearchStackParams
  | DetailStackParams
>;
export type AssignmentDetailParamList = SharedParamList<
  | AssignmentStackParams
  | CourseStackParams
  | TodayStackParams
  | SearchStackParams
  | DetailStackParams
>;
export type FileDetailParamList = SharedParamList<
  | NoticeStackParams
  | AssignmentStackParams
  | FileStackParams
  | CourseStackParams
  | TodayStackParams
  | SearchStackParams
  | AssignmentSubmissionStackParams
  | DetailStackParams
>;
export type CourseDetailParamList = SharedParamList<
  CourseStackParams | TodayStackParams | DetailStackParams
>;
export type AssignmentSubmissionParamList = SharedParamList<
  AssignmentSubmissionStackParams | DetailStackParams
>;
export type ScheduleParamList = SharedParamList<
  TodayStackParams | DetailStackParams
>;
export type CourseInformationParamList = SharedParamList<
  CourseInformationStackParams | DetailStackParams
>;
export type CourseXParamList = SharedParamList<
  CourseXStackParams | DetailStackParams
>;

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootStackParams {}
  }
}
