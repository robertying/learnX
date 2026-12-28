import SwiftUI
import Testing
import UIKit

@testable import react_native_bottom_tabs

/// What patches/react-native-bottom-tabs@1.5.1.patch changes that can be checked outside a running tab bar: the
/// label font, the tab view's retain cycle, passing sidebar events on to SwiftUI's own sidebar delegate, and when
/// the safe area is handed over again. What it changes in a running one is in BottomTabsHostedPatchTests, and its other
/// tab bar changes (Mac Catalyst toolbar, where the columns' bars end up) are checked by ios/learnXUITests.
@MainActor
@Suite struct BottomTabsPatchTests {
  @Test func keepsTheSystemLabelFontWithoutASize() {
    let attributes = TabBarFontSize.createFontAttributes(size: nil, color: .red)
    #expect(attributes[.font] == nil)
    #expect(attributes[.foregroundColor] as? UIColor == .red)
  }

  @Test func setsAFontForAnExplicitSize() throws {
    let font = try #require(TabBarFontSize.createFontAttributes(size: 12)[.font] as? UIFont)
    #expect(font.pointSize == 12)
  }

  @Test func defaultSizeWithAFamilyOrWeight() throws {
    let font = try #require(TabBarFontSize.createFontAttributes(size: nil, weight: "600")[.font] as? UIFont)
    #expect(font.pointSize == TabBarFontSize.defaultSize)
  }

  @Test func tabViewIsReleasedAfterItsHostingControllerIsMade() throws {
    weak var released: TabViewProvider?
    let parent = UIViewController()
    autoreleasepool {
      let tabView = TabViewProvider(frame: CGRect(x: 0, y: 0, width: 400, height: 800))
      parent.view.addSubview(tabView)
      tabView.layoutIfNeeded()
      // It made its hosting controller, which holds the closures that called back into it.
      #expect(!parent.children.isEmpty)
      tabView.removeFromSuperview()
      for child in parent.children {
        child.willMove(toParent: nil)
        child.removeFromParent()
      }
      released = tabView
    }
    #expect(released == nil)
  }

  @Test func tabBarDelegateIsReleasedWithItsModifier() throws {
    let tabController = UITabBarController()
    weak var delegate: UITabBarControllerDelegate?
    try autoreleasepool {
      let view = EmptyView().onTabItemEvent(disablePageAnimations: false, { _, _, _ in false }, onSelectTab: { _, _ in })
      let modified = try #require(view as? ModifiedContent<EmptyView, TabItemEventModifier>)
      modified.modifier.handle(tabController: tabController)
      delegate = tabController.delegate
      #expect(delegate != nil)
    }
    // The tab bar controller holds its delegate weakly, so only the modifier keeps it.
    #expect(delegate == nil)
  }

  /// SwiftUI's TabView puts back the sidebar state its delegate last saw on each update, so the patch's delegate
  /// passes the user's changes on to it instead of replacing it.
  @Test func passesSidebarEventsOnToTheTabViewsDelegate() throws {
    guard #available(iOS 18.0, *) else { return }
    let tabController = UITabBarController()
    let tabView = SidebarDelegateRecorder()
    tabController.sidebar.delegate = tabView

    // Each update of the tab view makes the modifier again, which handles the tab bar controller and is dropped.
    for _ in 0..<2 {
      try autoreleasepool {
        let view = EmptyView().onTabItemEvent(disablePageAnimations: false, { _, _, _ in false }, onSelectTab: { _, _ in })
        let modified = try #require(view as? ModifiedContent<EmptyView, TabItemEventModifier>)
        modified.modifier.handle(tabController: tabController)
      }
    }

    let delegate = try #require(tabController.sidebar.delegate)
    #expect(delegate !== tabView)
    delegate.tabBarController?(
      tabController,
      sidebarVisibilityWillChange: tabController.sidebar,
      animator: SidebarAnimator()
    )
    #expect(tabView.visibilityChanges == 1)
    let forwarded = #selector(SidebarDelegateRecorder.tabBarController(_:sidebar:willBeginDisplaying:))
    #expect(delegate.responds(to: forwarded))
  }

  @available(iOS 18.0, *)
  @Test func handsTheSafeAreaOverAtTheTwoLayoutsAfterEachSidebarMove() throws {
    let tab = SafeAreaRecordingController()
    let tabController = SidebarMoveTabBarController()
    tabController.mode = .tabSidebar
    // Narrow, or on an iPad the move also changes the area under the tab bar, which hands it over once more.
    tabController.traitOverrides.horizontalSizeClass = .compact
    tabController.viewControllers = [tab]
    let view = EmptyView().onTabItemEvent(disablePageAnimations: false, { _, _, _ in false }, onSelectTab: { _, _ in })
    let modified = try #require(view as? ModifiedContent<EmptyView, TabItemEventModifier>)
    // With its superclass hooked too, whose layout the subclass's hook calls: each layout still counts once.
    modified.modifier.handle(tabController: UITabBarController())
    modified.modifier.handle(tabController: tabController)

    func layOut() {
      tabController.view.setNeedsLayout()
      tabController.view.layoutIfNeeded()
    }
    // UIKit hands the safe area over for the sidebar it starts with, and for layouts that don't move it.
    layOut()
    layOut()
    #expect(tab.changes.isEmpty)

    // Each time changed and put back: at the layout that sees the move (SwiftUI's, which can come before UIKit has
    // the bar's new safe area) and at the next one, and not after.
    tabController.sidebar.isHidden.toggle()
    layOut()
    #expect(tab.changes == [1, 0])
    layOut()
    #expect(tab.changes == [1, 0, 1, 0])
    layOut()
    #expect(tab.changes == [1, 0, 1, 0])

    tabController.sidebar.isHidden.toggle()
    layOut()
    layOut()
    layOut()
    #expect(tab.changes == [1, 0, 1, 0, 1, 0, 1, 0])
  }

  /// The tab bar can come back over a tab without a sidebar move, as when a narrow window's sidebar overlay closes on
  /// a tab tap: the tab is handed the safe area again when the area the tab bar leaves it changes.
  @available(iOS 26.0, *)
  @Test func handsTheSafeAreaOverWhenTheAreaUnderTheTabBarChanges() async throws {
    let tab = HorizontalBarsController()
    let tabController = ContentChangeTabBarController()
    tabController.viewControllers = [tab]
    // UIKit asks a tab for its bars only in a window.
    let window = try await makeTestWindow()
    window.rootViewController = tabController
    window.isHidden = false
    defer {
      window.isHidden = true
      window.rootViewController = nil
    }
    let view = EmptyView().onTabItemEvent(disablePageAnimations: false, { _, _, _ in false }, onSelectTab: { _, _ in })
    let modified = try #require(view as? ModifiedContent<EmptyView, TabItemEventModifier>)
    modified.modifier.handle(tabController: tabController)

    func layOut() {
      tabController.view.setNeedsLayout()
      tabController.view.layoutIfNeeded()
    }
    layOut()
    layOut()
    #expect(tab.changes.isEmpty)

    let content = tabController.contentLayoutGuide.layoutFrame
    tabController.setTabBarHidden(!tabController.isTabBarHidden, animated: false)
    layOut()
    try #require(tabController.contentLayoutGuide.layoutFrame != content, "the tab bar didn't change the content area")
    #expect(tab.changes == [1, 0])
    layOut()
    #expect(tab.changes == [1, 0])
  }
}

/// Its own class, as the patch hooks the layout of each tab bar controller class it is given.
private final class ContentChangeTabBarController: UITabBarController {}

/// Its own class, as the patch hooks the layout of each tab bar controller class it is given.
private final class SidebarMoveTabBarController: UITabBarController {}

/// The tops of the extra safe area it is given.
private class SafeAreaRecordingController: UIViewController {
  var changes: [CGFloat] = []

  override var additionalSafeAreaInsets: UIEdgeInsets {
    didSet { changes.append(additionalSafeAreaInsets.top) }
  }
}

/// With the tab bar at the bottom or the top on every device: a vertical bar (iPhone Duo) keeps its strip at the side,
/// where the status bar is too, so hiding the tab bar there leaves the content area as it is.
private final class HorizontalBarsController: SafeAreaRecordingController {
  @available(iOS 27.1, *)
  override var preferredVerticalBarBehavior: UIVerticalBarBehavior { .disabled }
}

@available(iOS 18.0, *)
private final class SidebarDelegateRecorder: NSObject, UITabBarController.Sidebar.Delegate {
  var visibilityChanges = 0

  func tabBarController(
    _ tabBarController: UITabBarController,
    sidebarVisibilityWillChange sidebar: UITabBarController.Sidebar,
    animator: any UITabBarController.Sidebar.Animating
  ) {
    visibilityChanges += 1
  }

  func tabBarController(
    _ tabBarController: UITabBarController,
    sidebar: UITabBarController.Sidebar,
    willBeginDisplaying tab: UITab
  ) {}
}

@available(iOS 18.0, *)
final class SidebarAnimator: NSObject, UITabBarController.Sidebar.Animating {
  func addAnimations(_ animations: @escaping () -> Void) {}
  func addCompletion(_ completion: @escaping () -> Void) {}
}
