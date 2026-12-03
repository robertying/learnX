import SwiftUI
import Testing
import UIKit

@testable import react_native_bottom_tabs

/// What patches/react-native-bottom-tabs@1.5.1.patch changes that can be checked outside a running tab bar: the
/// label font, the tab view's retain cycle, and passing sidebar events on to SwiftUI's own sidebar delegate. Its tab
/// bar changes (Mac Catalyst toolbar, sidebar state, safe area) are checked by ios/learnXUITests.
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
private final class SidebarAnimator: NSObject, UITabBarController.Sidebar.Animating {
  func addAnimations(_ animations: @escaping () -> Void) {}
  func addCompletion(_ completion: @escaping () -> Void) {}
}
