import SwiftUI
import Testing
import UIKit

@testable import react_native_bottom_tabs

@MainActor private var isPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }

/// What patches/react-native-bottom-tabs@1.5.1.patch changes in a running tab bar: SwiftUI picks a symbol's variant, a
/// tab stays selected until JS confirms it, a selection UIKit makes on its own is reported, the sidebar stays as the
/// user left it across launches, and the tab bar controller disappears while it can still reach its window. The tab
/// view is the one React Native mounts, in a window of its own.
@MainActor
@Suite(.serialized) struct BottomTabsHostedPatchTests {
  /// The system's choice: filled in a tab bar, the outline in a sidebar.
  @Test func theSymbolTakesTheVariantAroundIt() throws {
    func image(_ view: some View, _ variant: SymbolVariants) throws -> Data {
      let renderer = ImageRenderer(content: view.symbolVariant(variant))
      let image = try #require(renderer.uiImage)
      return try #require(image.pngData())
    }
    let item = TabItem(title: nil, icon: nil, sfSymbol: "house", labeled: false, iconRenderingMode: nil)
    #expect(try image(item, .fill) == image(Image(systemName: "house.fill"), .none))
    #expect(try image(item, .none) == image(Image(systemName: "house"), .none))
  }

  @available(iOS 27.0, *)
  @Test func aTappedTabStaysSelectedUntilJSConfirmsIt() async throws {
    let tabs = try await HostedTabs()
    defer { tabs.close() }
    try tabs.tap("files")
    #expect(tabs.selections == ["files"])

    // An update of the tab view before JS has rendered the tab.
    tabs.view.labeled.toggle()
    try await tabs.settle()
    #expect(tabs.controller.selectedTab?.identifier == tabs.tab("files").identifier)
    #expect(tabs.selections == ["files"])
  }

  /// As Mac Catalyst does, which switches tabs in the window's toolbar without asking first.
  @available(iOS 27.0, *)
  @Test func aSelectionUIKitMakesItselfIsReported() async throws {
    let tabs = try await HostedTabs()
    defer { tabs.close() }
    let delegate = try #require(tabs.controller.delegate)
    let previous = tabs.controller.selectedTab
    delegate.tabBarController?(tabs.controller, didSelectTab: tabs.tab("files"), previousTab: previous)
    #expect(tabs.selections == ["files"])
  }

  @available(iOS 27.0, *)
  @Test func aSelectionFromJSIsNotReportedBack() async throws {
    let tabs = try await HostedTabs()
    defer { tabs.close() }
    tabs.view.selectedPage = "files"
    try await tabs.settle { tabs.controller.selectedTab?.identifier == tabs.tab("files").identifier }
    #expect(tabs.controller.selectedTab?.identifier == tabs.tab("files").identifier)
    #expect(tabs.selections.isEmpty)
  }

  /// Mac Catalyst and foldables put the tab bar outside the tab bar controller's view, and UIKit takes it out again only
  /// when the controller disappears with its window still in reach.
  @Test func theTabBarControllerDisappearsBeforeItsWindowIsGone() async throws {
    let tabs = try await HostedTabs()
    defer { tabs.close() }
    let recorder = DisappearanceRecorder()
    let hosting = try #require(tabs.root.children.first)
    hosting.addChild(recorder)
    hosting.view.addSubview(recorder.view)
    recorder.didMove(toParent: hosting)
    try await tabs.settle()

    tabs.view.removeFromSuperview()
    #expect(recorder.hadWindow == [true])
  }

  private static let sidebarKey = "RNBottomTabsSidebarHidden"

  private func withSavedSidebar(_ hidden: Bool, _ body: () async throws -> Void) async throws {
    let saved = UserDefaults.standard.object(forKey: Self.sidebarKey)
    defer { UserDefaults.standard.set(saved, forKey: Self.sidebarKey) }
    UserDefaults.standard.set(hidden, forKey: Self.sidebarKey)
    try await body()
  }

  @available(iOS 18.0, *)
  @Test(.enabled { await isPad }, arguments: [true, false])
  func theSidebarOpensAsItWasLeftAndIsKept(hidden: Bool) async throws {
    try await withSavedSidebar(hidden) {
      let tabs = try await HostedTabs(sidebar: true)
      defer { tabs.close() }
      try await tabs.settle { tabs.controller.sidebar.isHidden == hidden }
      #expect(tabs.controller.sidebar.isHidden == hidden)

      var isKept: Bool { UserDefaults.standard.object(forKey: Self.sidebarKey) as? Bool == !hidden }
      tabs.controller.sidebar.isHidden = !hidden
      try await tabs.settle { isKept }
      #expect(isKept)
    }
  }

  /// A narrow window has no sidebar to choose.
  @available(iOS 18.0, *)
  @Test(.enabled { await isPad }) func aNarrowWindowLeavesTheSavedSidebar() async throws {
    try await withSavedSidebar(false) {
      let tabs = try await HostedTabs(sidebar: true)
      defer { tabs.close() }
      tabs.root.traitOverrides.horizontalSizeClass = .compact
      try await tabs.settle { tabs.controller.traitCollection.horizontalSizeClass == .compact }
      UserDefaults.standard.set(false, forKey: Self.sidebarKey)
      tabs.controller.sidebar.isHidden = true
      let delegate = try #require(tabs.controller.sidebar.delegate)
      delegate.tabBarController?(
        tabs.controller, sidebarVisibilityWillChange: tabs.controller.sidebar, animator: SidebarAnimator())
      #expect(UserDefaults.standard.object(forKey: Self.sidebarKey) as? Bool == false)
    }
  }
}

private final class DisappearanceRecorder: UIViewController {
  /// Whether the view had its window, for each time it disappeared.
  var hadWindow: [Bool] = []

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    hadWindow.append(view.window != nil)
  }
}

/// A window with the whole screen, hidden until shown. Run alone, a test can start before the app's scene connects.
@MainActor func makeTestWindow() async throws -> UIWindow {
  for _ in 0..<50 where UIApplication.shared.connectedScenes.isEmpty {
    try await Task.sleep(for: .milliseconds(100))
  }
  return UIWindow(windowScene: try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene))
}

/// A `TabViewProvider` with two tabs, set up as RCTTabViewComponentView does, in a window with the whole screen.
@MainActor private final class HostedTabs {
  let view: TabViewProvider
  let root = UIViewController()
  let window: UIWindow
  /// The view holds its delegate weakly.
  private let events = TabEvents()
  var selections: [String] { events.selections }

  init(sidebar: Bool = false) async throws {
    window = try await makeTestWindow()
    view = TabViewProvider(delegate: events)
    view.frame = window.bounds
    view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.labeled = true
    view.sidebarAdaptable = sidebar
    view.itemsData = ["notices", "files"].map {
      TabInfo(
        key: $0, title: $0.capitalized, badge: nil, sfSymbol: "house", focusedSfSymbol: nil, activeTintColor: nil,
        iconRenderingMode: nil, hidden: false, testID: "\($0)-tab", role: nil)
    }
    view.insertChild(UIView(), at: 0)
    view.insertChild(UIView(), at: 1)
    view.selectedPage = "notices"
    root.view.addSubview(view)
    window.rootViewController = root
    window.isHidden = false
    try await settle { self.controllerIfMade?.selectedViewController != nil }
  }

  func close() {
    window.isHidden = true
    window.rootViewController = nil
  }

  /// SwiftUI updates the tab bar over a few turns of the run loop, more on a busy machine, and UIKit animates it.
  func settle(until condition: () -> Bool = { true }) async throws {
    window.layoutIfNeeded()
    for _ in 0..<100 where !condition() {
      try await Task.sleep(for: .milliseconds(50))
    }
    try await Task.sleep(for: .milliseconds(700))
    window.layoutIfNeeded()
  }

  private var controllerIfMade: UITabBarController? {
    func find(_ parent: UIViewController) -> UITabBarController? {
      parent as? UITabBarController ?? parent.children.lazy.compactMap(find).first
    }
    return find(root)
  }
  var controller: UITabBarController { controllerIfMade! }

  @available(iOS 18.0, *)
  func tab(_ key: String) -> UITab {
    controller.tabs[["notices", "files"].firstIndex(of: key)!]
  }

  /// What UIKit does for a tap on a tab.
  @available(iOS 18.0, *)
  func tap(_ key: String) throws {
    let tab = tab(key)
    let previous = controller.selectedTab
    let delegate = try #require(controller.delegate)
    if delegate.tabBarController?(controller, shouldSelectTab: tab) ?? true {
      controller.selectedTab = tab
      delegate.tabBarController?(controller, didSelectTab: tab, previousTab: previous)
    }
  }
}

private final class TabEvents: TabViewProviderDelegate {
  private(set) var selections: [String] = []

  func onPageSelected(key: String, reactTag: NSNumber?) { selections.append(key) }
  func onLongPress(key: String, reactTag: NSNumber?) {}
  func onTabBarMeasured(height: Int, reactTag: NSNumber?) {}
  func onLayout(size: CGSize, reactTag: NSNumber?) {}
}
