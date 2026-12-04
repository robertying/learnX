import {
  Children,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { AppState } from 'react-native';
import type { DetailNavigationContainerRef } from './types';
import {
  SafeAreaFrameContext,
  SafeAreaInsetsContext,
  SafeAreaProvider,
  useSafeAreaFrame,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import type { Metrics } from 'react-native-safe-area-context';
import { Split } from 'react-native-screens/experimental';
import type {
  SplitDisplayMode,
  SplitHostCommands,
} from 'react-native-screens/experimental';
import SplitSizes from 'constants/SplitSizes';
import { SplitViewContext } from './SplitView';

export interface NativeSplitViewProps {
  detailNavigationContainerRef: DetailNavigationContainerRef;
  /**
   * Shown in a column of its own before the master one, which makes it the
   * system's sidebar.
   */
  sidebar?: React.ReactNode;
}

// Indices into the column metrics, which don't follow the columns' order: the
// sidebar comes first where there is one.
const masterColumn = 0;
const detailColumn = 1;
const sidebarColumn = 2;

const displayModesWithSidebar = new Set<SplitDisplayMode>([
  'twoBesideSecondary',
  'twoOverSecondary',
  'twoDisplaceSecondary',
]);

// UIKit only sizes the columns and reports their safe areas once the split is in
// the window, which a tab that hasn't been opened yet isn't. All the splits are
// laid out alike, so until then a column goes by what the one on screen reports.
const reportedColumnMetrics: (Metrics | undefined)[] = [];
const columnMetricsListeners = new Set<() => void>();

const subscribeToColumnMetrics = (listener: () => void) => {
  columnMetricsListeners.add(listener);
  return () => {
    columnMetricsListeners.delete(listener);
  };
};

const useReportedColumnMetrics = (column: number) =>
  useSyncExternalStore(
    subscribeToColumnMetrics,
    () => reportedColumnMetrics[column],
  );

// Off screen, a column's safe area provider still reports, with insets that
// aren't the column's.
const useColumnAppearance = () => {
  const [onScreen, setOnScreen] = useState(false);

  const handlers = {
    onDidAppear: () => setOnScreen(true),
    onDidDisappear: () => setOnScreen(false),
  };

  return { onScreen, handlers };
};

// Whether a split has been on screen, for new ones to have its layout to go by.
export const useSplitLaidOut = () =>
  useReportedColumnMetrics(masterColumn) !== undefined;

const ColumnSafeArea: React.FC<
  React.PropsWithChildren<{
    column: number;
    appearance: ReturnType<typeof useColumnAppearance>;
  }>
> = ({ column, appearance: { onScreen }, children }) => {
  const insets = useSafeAreaInsets();
  const frame = useSafeAreaFrame();
  const shared = useReportedColumnMetrics(column);

  const [reported, setReported] = useState<Metrics>();
  if (onScreen && (reported?.insets !== insets || reported?.frame !== frame)) {
    setReported({ insets, frame });
  }

  useEffect(() => {
    if (onScreen) {
      reportedColumnMetrics[column] = { insets, frame };
      columnMetricsListeners.forEach(listener => listener());
    }
  }, [column, onScreen, insets, frame]);

  const metrics = reported ?? shared ?? { insets, frame };

  return (
    <SafeAreaInsetsContext.Provider value={metrics.insets}>
      <SafeAreaFrameContext.Provider value={metrics.frame}>
        {children}
      </SafeAreaFrameContext.Provider>
    </SafeAreaInsetsContext.Provider>
  );
};

/**
 * Backed by UISplitViewController, so whether the columns sit side by side,
 * where the hinge falls, and where the bars go are all decided by the system.
 */
const NativeSplitViewProvider: React.FC<
  React.PropsWithChildren<NativeSplitViewProps>
> = ({ detailNavigationContainerRef, sidebar, children }) => {
  const [master, detail] = Children.toArray(children);

  // UIKit reports the initial collapse, but not an initial expansion.
  const [expanded, setExpanded] = useState(true);
  // Only ever set by the user. UIKit passes through other display modes on its
  // own, e.g. while expanding; were those fed back as the preferred one, the
  // master pane could be left hidden for good.
  // The master pane starts beside the detail one where it fits. The sidebar
  // starts as it was last left (natively, see `sidebarAutosaveName`).
  const [preferredDisplayMode, setPreferredDisplayMode] =
    useState<SplitDisplayMode>(
      sidebar === undefined ? 'oneBesideSecondary' : 'automatic',
    );
  // What UIKit actually shows, for display only.
  const [displayMode, setDisplayMode] = useState<SplitDisplayMode>();

  const masterWidth = useReportedColumnMetrics(masterColumn)?.frame.width;
  const detailWidth = useReportedColumnMetrics(detailColumn)?.frame.width;
  const sidebarWidth = useReportedColumnMetrics(sidebarColumn)?.frame.width;
  const masterAppearance = useColumnAppearance();
  const detailAppearance = useColumnAppearance();
  const sidebarAppearance = useColumnAppearance();

  // UIKit has collapsed the split, if it's going to, by the time its columns
  // first appear; until then `expanded` is only a guess.
  const [laidOut, setLaidOut] = useState(false);
  if (masterAppearance.onScreen && !laidOut) {
    setLaidOut(true);
  }

  const hasSidebar = sidebar !== undefined;
  const showDetail = expanded;
  const fullScreen = preferredDisplayMode === 'secondaryOnly';
  // Not hidden for full screen. UIKit also shows the detail pane alone where
  // the list doesn't fit beside it, an iPad window narrower than about 730
  // points, as in a plain split view. The list then slides in over the detail
  // pane from a button in the detail pane's header, and goes away once it
  // opens an item there.
  const showMaster = displayMode !== 'secondaryOnly' || !fullScreen;
  const splitRef = useRef<SplitHostCommands>(null);
  const listHiddenForRoom =
    !hasSidebar && showDetail && displayMode === 'secondaryOnly' && !fullScreen;
  const showList = useCallback(() => splitRef.current?.show('primary'), []);
  const listOverDetail = !hasSidebar && displayMode === 'oneOverSecondary';
  useEffect(() => {
    if (!listOverDetail) {
      return;
    }
    return detailNavigationContainerRef.current?.addListener('state', () =>
      splitRef.current?.show('secondary'),
    );
  }, [listOverDetail, detailNavigationContainerRef]);
  // Hidden with the system's button. Taken to be shown until UIKit reports a
  // display mode.
  const sidebarHidden =
    hasSidebar &&
    displayMode !== undefined &&
    !displayModesWithSidebar.has(displayMode);

  // The master pane comes back with the sidebar as it was.
  const sidebarHiddenBeforeMaster = useRef(false);
  const toggleMaster = useCallback(
    (show: boolean) => {
      if (!show) {
        sidebarHiddenBeforeMaster.current = sidebarHidden;
      }
      setPreferredDisplayMode(
        show
          ? hasSidebar && !sidebarHiddenBeforeMaster.current
            ? 'twoBesideSecondary'
            : 'oneBesideSecondary'
          : 'secondaryOnly',
      );
    },
    [hasSidebar, sidebarHidden],
  );

  // A master pane hidden for full screen would be saved with the scene and come
  // back hidden on the next launch, with nothing open to undo it. It's shown
  // while in the background and hidden again on return, which is in time for
  // the save when quitting on Mac (on iPad the save comes first, but that split
  // starts with the master pane shown anyway). That save can still happen
  // without it (e.g. the app is killed, or it was saved by an older version),
  // and the master pane comes back hidden without the screen that hid it.
  // UIKit reports the restored display mode once laid out; show the master
  // pane again unless it was hidden in this session.
  const handleDisplayModeWillChange = (nextDisplayMode: SplitDisplayMode) => {
    setDisplayMode(nextDisplayMode);
    if (nextDisplayMode === 'secondaryOnly' && !fullScreen) {
      setPreferredDisplayMode(
        hasSidebar ? 'twoBesideSecondary' : 'oneBesideSecondary',
      );
    }
  };
  const fullScreenInBackground = useRef(false);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background' && fullScreen) {
        fullScreenInBackground.current = true;
        toggleMaster(true);
      } else if (state === 'active' && fullScreenInBackground.current) {
        fullScreenInBackground.current = false;
        toggleMaster(false);
      }
    });
    return () => subscription.remove();
  }, [fullScreen, toggleMaster]);

  return (
    <SplitViewContext.Provider
      value={{
        detailNavigationContainerRef: showDetail
          ? detailNavigationContainerRef
          : null,
        showDetail,
        laidOut,
        showMaster,
        toggleMaster,
        showList: listHiddenForRoom ? showList : undefined,
        masterWidth: masterWidth ?? SplitSizes.masterWidth,
      }}
    >
      <Split.Host
        ref={splitRef}
        preferredDisplayMode={preferredDisplayMode}
        // Kept in the app's user defaults, as an NSSplitView's autosave keeps
        // it on the Mac: UIKit only restores it with the window's saved state,
        // which quitting discards unless the user turned off "Close windows
        // when quitting an application".
        sidebarAutosaveName={hasSidebar ? 'Main' : undefined}
        preferredSplitBehavior="tile"
        // Tiled, UIKit shows the detail pane alone when it can't fit beside
        // the list, and on Mac that leaves no button to bring the list back.
        // The window can't be made narrower than the list beside this.
        columnMetrics={
          hasSidebar
            ? { minimumSecondaryColumnWidth: SplitSizes.minDetailWidth }
            : undefined
        }
        // In the sidebar's bar, which is in the window's title bar on Mac.
        // Without a sidebar the column's own bar is hidden, so the detail
        // stack's header draws the button (`showList`); with none, UIKit
        // squeezes the list beside the detail pane however narrow the window.
        displayModeButtonVisibility="automatic"
        primaryBackgroundStyle={hasSidebar ? 'sidebar' : undefined}
        topColumnForCollapsing={hasSidebar ? 'supplementary' : 'primary'}
        onCollapse={() => setExpanded(false)}
        onExpand={() => setExpanded(true)}
        onDisplayModeWillChange={e =>
          handleDisplayModeWillChange(
            e.nativeEvent.nextDisplayMode as SplitDisplayMode,
          )
        }
      >
        {/* The secondary column extends underneath the primary one (and any
              vertical bar); UIKit reports both as safe area insets of the column. */}
        {hasSidebar && (
          <Split.Column
            style={{ width: sidebarWidth }}
            {...sidebarAppearance.handlers}
          >
            <SafeAreaProvider>
              <ColumnSafeArea
                column={sidebarColumn}
                appearance={sidebarAppearance}
              >
                {sidebar}
              </ColumnSafeArea>
            </SafeAreaProvider>
          </Split.Column>
        )}
        <Split.Column
          style={{ width: masterWidth }}
          {...masterAppearance.handlers}
        >
          <SafeAreaProvider>
            <ColumnSafeArea column={masterColumn} appearance={masterAppearance}>
              {master}
            </ColumnSafeArea>
          </SafeAreaProvider>
        </Split.Column>
        <Split.Column
          style={{ width: detailWidth }}
          {...detailAppearance.handlers}
        >
          <SafeAreaProvider>
            <ColumnSafeArea column={detailColumn} appearance={detailAppearance}>
              {detail}
            </ColumnSafeArea>
          </SafeAreaProvider>
        </Split.Column>
      </Split.Host>
    </SplitViewContext.Provider>
  );
};

export default NativeSplitViewProvider;
