import ObjectiveC
import Testing
import UIKit

@MainActor private var isPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }

/// What patches/react-native-screens@4.31.0.patch changes in `SplitHost`: a three-column split keeps whether its
/// sidebar is hidden, columns mounted before the host joins a window are shown and wrapped again only when they
/// change, unset column widths are the system's, the columns of a half-open foldable meet in the middle, the primary
/// column draws a separator, and a screen's safe area under a floating tab bar starts where UIKit puts a column's bar.
/// The views are the ones React Native mounts, given their props directly, in a window of their own.
@MainActor
@Suite(.serialized) struct ScreensSplitPatchTests {
  private let sidebarName = "ScreensSplitPatchTests"
  private var sidebarKey: String { sidebarKey(sidebarName) }
  private func sidebarKey(_ name: String) -> String { "RNSSplit Sidebar Hidden \(name)" }

  private func withSavedSidebar(
    _ hidden: Bool?, name: String? = nil, _ body: () async throws -> Void
  ) async throws {
    let key = sidebarKey(name ?? sidebarName)
    UserDefaults.standard.set(hidden, forKey: key)
    defer { UserDefaults.standard.removeObject(forKey: key) }
    try await body()
  }

  private var savedSidebar: Bool? {
    UserDefaults.standard.object(forKey: sidebarKey) as? Bool
  }

  // MARK: Columns

  @Test func columnsMountedBeforeTheHostJoinsAWindowAreShown() async throws {
    let split = try await SplitHost(columns: 2)
    split.show()
    #expect(split.wrappers.count == 2)
    #expect(split.wrappers.map(\.viewControllers.first) == split.columnControllers)
  }

  @Test func columnsAreWrappedAgainOnlyWhenTheyChange() async throws {
    let split = try await SplitHost(columns: 2)
    split.show()
    let wrappers = split.wrappers

    split.updateColumns()
    #expect(split.wrappers.elementsEqual(wrappers, by: ===))

    try split.replaceColumn(at: 1)
    #expect(split.wrappers.map(\.viewControllers.first) == split.columnControllers)
    #expect(!split.wrappers.elementsEqual(wrappers, by: ===))
  }

  // MARK: Column widths

  @Test func unsetWidthsAreTheSystems() async throws {
    let split = try await SplitHost(columns: 2)
    split.show()
    split.setProps(["maximumPrimaryColumnWidth": 420, "preferredPrimaryColumnWidthOrFraction": 380])
    #expect(split.controller.maximumPrimaryColumnWidth == 420)
    #expect(split.controller.preferredPrimaryColumnWidth == 380)

    split.setProps(["maximumPrimaryColumnWidth": -1, "preferredPrimaryColumnWidthOrFraction": -1])
    let automatic = UISplitViewController.automaticDimension
    #expect(split.controller.maximumPrimaryColumnWidth == automatic)
    #expect(split.controller.preferredPrimaryColumnWidth == automatic)
    #expect(split.controller.preferredPrimaryColumnWidthFraction == automatic)
  }

  @Test func halfOpenColumnsMeetAtTheHinge() async throws {
    let split = try await SplitHost(columns: 2)
    split.show()
    split.setProps(["maximumPrimaryColumnWidth": 320, "preferredPrimaryColumnWidthOrFraction": 0.3])

    split.setHingePartiallyOpen(true)
    #expect(split.controller.preferredPrimaryColumnWidth == split.host.bounds.width / 2)
    #expect(split.controller.maximumPrimaryColumnWidth == split.host.bounds.width / 2)

    // The middle moves with the view, as on rotation.
    split.host.frame.size.width -= 100
    split.host.layoutIfNeeded()
    #expect(split.controller.preferredPrimaryColumnWidth == split.host.bounds.width / 2)

    split.setHingePartiallyOpen(false)
    #expect(split.controller.preferredPrimaryColumnWidthFraction == 0.3)
    #expect(split.controller.maximumPrimaryColumnWidth == 320)
  }

  // MARK: Sidebar

  @Test(arguments: [
    (true, .oneBesideSecondary),
    (false, .twoBesideSecondary),
    (nil, .automatic),
  ] as [(Bool?, UISplitViewController.DisplayMode)]) func theSidebarOpensAsItWasLeft(hidden: Bool?, displayMode: UISplitViewController.DisplayMode) async throws {
    try await withSavedSidebar(hidden) {
      let split = try await SplitHost(columns: 3, props: ["sidebarAutosaveName": sidebarName])
      split.show()
      #expect(split.controller.preferredDisplayMode == displayMode)
    }
  }

  @Test func aDisplayModeFromJSWinsOverTheSavedSidebar() async throws {
    try await withSavedSidebar(true) {
      let mode = UISplitViewController.DisplayMode.twoOverSecondary
      let split = try await SplitHost(
        columns: 3, props: ["sidebarAutosaveName": sidebarName, "preferredDisplayMode": mode.rawValue])
      split.show()
      #expect(split.controller.preferredDisplayMode == .twoOverSecondary)
    }
  }

  @Test func aSplitWithoutASidebarOrANameKeepsNothing() async throws {
    try await withSavedSidebar(true, name: "") {
      let unnamed = try await SplitHost(columns: 3)
      unnamed.show()
      #expect(unnamed.controller.preferredDisplayMode == .automatic)
    }
    try await withSavedSidebar(true) {
      let twoColumns = try await SplitHost(columns: 2, props: ["sidebarAutosaveName": sidebarName])
      twoColumns.show()
      #expect(twoColumns.controller.preferredDisplayMode == .automatic)
    }
  }

  @Test(.enabled { await isPad }) func hidingTheSidebarIsKept() async throws {
    try await withSavedSidebar(false) {
      let split = try await SplitHost(columns: 3, props: ["sidebarAutosaveName": sidebarName])
      split.show()
      try await settled { split.controller.displayMode.rawValue }

      split.controller.hide(.primary)
      try await wait { split.controller.displayMode == .oneBesideSecondary }
      #expect(savedSidebar == true)

      split.controller.show(.primary)
      try await wait { split.controller.displayMode != .oneBesideSecondary }
      #expect(savedSidebar == false)

      // Full screen hides every column but the secondary one and leaves the sidebar as it was.
      split.controller.preferredDisplayMode = .secondaryOnly
      try await wait { split.controller.displayMode == .secondaryOnly }
      #expect(savedSidebar == false)
    }
  }

  @Test(.enabled { await isPad }) func aCollapsedSplitLeavesTheSidebarAsItWas() async throws {
    try await withSavedSidebar(false) {
      let split = try await SplitHost(columns: 3, props: ["sidebarAutosaveName": sidebarName])
      split.root.traitOverrides.horizontalSizeClass = .compact
      split.show()
      try await wait { split.controller.isCollapsed }
      // The width decided the sidebar until it collapsed.
      UserDefaults.standard.set(false, forKey: sidebarKey)
      let delegate = try #require(split.controller.delegate)
      delegate.splitViewController?(split.controller, willChangeTo: .oneBesideSecondary)
      #expect(savedSidebar == false)
    }
  }

  /// UIKit can lay the split out in a display mode without announcing it, and before JS listens.
  @Test(.enabled { await isPad }) func theDisplayModeIsReportedOnceLaidOut() async throws {
    try await withSavedSidebar(true) {
      let split = try await SplitHost(columns: 3, props: ["sidebarAutosaveName": sidebarName])
      split.events.listening = false
      split.show()
      try await wait { split.controller.displayMode == .oneBesideSecondary }
      split.layOut()

      split.events.listening = true
      split.layOut()
      split.layOut()
      #expect(split.events.displayModes == [.oneBesideSecondary])
    }
  }

  // MARK: Bars and separator

  @Test(.enabled { await isPad }) func thePrimaryColumnDrawsASeparator() async throws {
    let split = try await SplitHost(columns: 2)
    split.show()
    split.layOut()
    try await wait { !split.controller.isCollapsed }
    let primary = try #require(split.wrapper(of: .primary))
    let line = try #require(separator(of: primary))
    #expect(!line.isHidden)
    #expect(line.frame.width == 1 / primary.traitCollection.displayScale)
    #expect(line.frame.height == primary.view.bounds.height)
    #expect(line.frame.maxX == primary.view.bounds.maxX)
    #expect(try separator(of: #require(split.wrapper(of: .secondary)))?.isHidden == true)

    // On the edge facing the secondary column.
    split.controller.primaryEdge = .trailing
    split.layOut()
    #expect(line.frame.minX == 0)

    split.root.traitOverrides.horizontalSizeClass = .compact
    try await wait { split.controller.isCollapsed }
    #expect(line.isHidden)

    split.root.traitOverrides.horizontalSizeClass = .regular
    try await wait { !split.controller.isCollapsed }
    #expect(!line.isHidden)
  }

  @Test(.enabled { await isPad }) func onlyASidebarKeepsItsBar() async throws {
    let twoColumns = try await SplitHost(columns: 2)
    twoColumns.show()
    twoColumns.layOut()
    #expect(twoColumns.wrappers.map(\.isNavigationBarHidden) == [true, true])

    let split = try await SplitHost(columns: 3)
    split.show()
    split.layOut()
    let primary = try #require(split.wrapper(of: .primary))
    #expect(!primary.isNavigationBarHidden)
    #expect(try #require(split.wrapper(of: .supplementary)).isNavigationBarHidden)
    #expect(try #require(split.wrapper(of: .secondary)).isNavigationBarHidden)
    #expect(separator(of: primary)?.isHidden == true)
  }

  private func separator(of wrapper: UINavigationController) -> UIView? {
    wrapper.view.subviews.first { $0.backgroundColor == .opaqueSeparator }
  }

  // MARK: Tabs

  /// Compared with a plain UISplitViewController in the same tab bar, whose bars are where UIKit puts them.
  @available(iOS 26.0, *)
  @Test(.enabled { await isPad }) func aScreensSafeAreaStartsWhereUIKitPutsAColumnsBar() async throws {
    let split = try await SplitHost(columns: 2)
    let plain = UISplitViewController(style: .doubleColumn)
    let plainColumn = UINavigationController(rootViewController: UIViewController())
    plain.setViewController(plainColumn, for: .primary)
    plain.setViewController(UINavigationController(rootViewController: UIViewController()), for: .secondary)
    split.root.title = "Split"
    plain.title = "Plain"
    let tabs = UITabBarController()
    tabs.viewControllers = [plain, split.root]
    split.show(in: tabs)
    try await wait { tabs.contentLayoutGuide.layoutFrame.minY > tabs.view.safeAreaInsets.top }
    let bar = plainColumn.navigationBar
    let barTop = try await settled { bar.convert(bar.bounds.origin, to: tabs.view).y }

    tabs.selectedViewController = split.root
    tabs.view.layoutIfNeeded()
    try await wait { !split.controller.isCollapsed }
    let column = try #require(split.columnControllers.first).view!
    let top = try await settled { column.convert(CGPoint(x: 0, y: column.safeAreaInsets.top), to: tabs.view).y }
    #expect(abs(top - barTop) < 1)
  }

  /// As a tab whose content mounts after it is selected: without the tab's safe area, the columns' bars sit under the
  /// tab bar.
  @available(iOS 26.0, *)
  @Test(.enabled { await isPad }) func aSplitJoiningAShownTabGetsItsSafeArea() async throws {
    let split = try await SplitHost(columns: 2)
    split.root.title = "Split"
    let tabs = UITabBarController()
    let other = UIViewController()
    other.title = "Other"
    tabs.viewControllers = [other, split.root]
    split.host.removeFromSuperview()
    split.show(in: tabs)
    try await wait { tabs.contentLayoutGuide.layoutFrame.minY > tabs.view.safeAreaInsets.top }

    tabs.selectedViewController = split.root
    tabs.view.layoutIfNeeded()
    split.root.view.addSubview(split.host)
    let column = try #require(split.columnControllers.first).view!
    let top = column.convert(CGPoint(x: 0, y: column.safeAreaInsets.top), to: tabs.view).y
    #expect(top >= tabs.contentLayoutGuide.layoutFrame.minY)
  }
}

/// Waits for UIKit, whose split view changes are animated.
@MainActor private func wait(
  sourceLocation: SourceLocation = #_sourceLocation, until condition: () -> Bool
) async throws {
  for _ in 0..<100 where !condition() {
    try await Task.sleep(for: .milliseconds(50))
  }
  try #require(condition(), "timed out", sourceLocation: sourceLocation)
}

/// What `value` is once UIKit's animations have left it alone for a while.
@MainActor @discardableResult private func settled<Value: Equatable>(_ value: () -> Value) async throws -> Value {
  var last = value()
  var same = 0
  for _ in 0..<100 where same < 12 {
    try await Task.sleep(for: .milliseconds(50))
    let now = value()
    same = now == last ? same + 1 : 0
    last = now
  }
  return last
}

/// An `RNSSplitHostComponentView` with its columns mounted, as React Native mounts them. Its classes are only declared
/// for Objective-C++, so they're reached by name.
@MainActor private final class SplitHost {
  let host: UIView
  let root = UIViewController()
  let events = SplitEvents()
  private var columns: [UIView] = []
  private var window: UIWindow?

  init(columns count: Int, props: [String: Any] = [:]) async throws {
    // Run alone, the suite can start before the app's scene connects.
    for _ in 0..<50 where UIApplication.shared.connectedScenes.isEmpty {
      try await Task.sleep(for: .milliseconds(100))
    }
    let hostClass = try #require(NSClassFromString("RNSSplitHostComponentView") as? UIView.Type)
    host = hostClass.init(frame: .zero)
    host.setValue(events, forKey: "reactEventEmitter")
    for (name, value) in props {
      host.setValue(value, forKey: name)
    }
    // Props arrive before the host joins a window, which applies them.
    host.setValue(true, forKey: "needsSplitAppearanceUpdate")
    host.setValue(true, forKey: "needsSplitDisplayModeUpdate")
    for index in 0..<count {
      try mountColumn(at: index)
    }
    root.view.addSubview(host)
  }

  isolated deinit {
    window?.isHidden = true
    window?.rootViewController = nil
  }

  /// Joins a window that has the whole screen, by itself or in `container`.
  func show(in container: UIViewController? = nil) {
    let scene = UIApplication.shared.connectedScenes.first as! UIWindowScene
    let window = UIWindow(windowScene: scene)
    self.window = window
    root.view.frame = window.bounds
    host.frame = root.view.bounds
    host.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    window.rootViewController = container ?? root
    window.isHidden = false
    layOut()
  }

  func layOut() {
    controllerIfMade?.view.frame = host.bounds
    controllerIfMade?.view.setNeedsLayout()
    window?.layoutIfNeeded()
  }

  private var controllerIfMade: UISplitViewController? { host.value(forKey: "_controller") as? UISplitViewController }
  var controller: UISplitViewController { controllerIfMade! }
  /// The navigation controller each column is in. By column, as a collapsed split has them all in one stack.
  var wrappers: [UINavigationController] {
    let order: [UISplitViewController.Column] =
      controller.style == .tripleColumn ? [.primary, .supplementary, .secondary] : [.primary, .secondary]
    return order.compactMap(wrapper(of:))
  }
  var columnControllers: [UIViewController] { columns.map { $0.value(forKey: "controller") as! UIViewController } }

  func wrapper(of column: UISplitViewController.Column) -> UINavigationController? {
    controller.viewController(for: column) as? UINavigationController
  }

  // MARK: What React Native calls

  private func call(_ name: String, column: UIView, at index: Int) throws {
    let selector = NSSelectorFromString(name)
    let method = try #require(class_getInstanceMethod(type(of: host), selector))
    typealias Mount = @convention(c) (AnyObject, Selector, AnyObject, Int) -> Void
    unsafeBitCast(method_getImplementation(method), to: Mount.self)(host, selector, column, index)
  }

  private func mountColumn(at index: Int) throws {
    let columnClass = try #require(NSClassFromString("RNSSplitScreenComponentView") as? UIView.Type)
    let column = columnClass.init(frame: .zero)
    try call("mountChildComponentView:index:", column: column, at: index)
    columns.insert(column, at: index)
  }

  func replaceColumn(at index: Int) throws {
    try call("unmountChildComponentView:index:", column: columns.remove(at: index), at: index)
    try mountColumn(at: index)
    updateColumns()
  }

  /// The end of a transaction that mounted columns.
  func updateColumns() {
    controller.perform(NSSelectorFromString("setNeedsUpdateOfChildViewControllers"))
    controller.perform(NSSelectorFromString("reactMountingTransactionDidMount"))
  }

  /// A transaction that changed props.
  func setProps(_ props: [String: Any]) {
    for (name, value) in props {
      host.setValue(value, forKey: name)
    }
    controller.perform(NSSelectorFromString("setNeedsAppearanceUpdate"))
    controller.perform(NSSelectorFromString("reactMountingTransactionDidMount"))
  }

  /// What `UIHingeInteraction` calls as a foldable opens and closes.
  func setHingePartiallyOpen(_ partiallyOpen: Bool) {
    host.setValue(partiallyOpen, forKey: "hingePartiallyOpen")
  }
}

/// Takes the events the split sends to JS.
@MainActor private final class SplitEvents: NSObject {
  /// Whether React Native has connected the events, as `RNSSplitHostComponentEventEmitter` answers.
  var listening = true
  var displayModes: [UISplitViewController.DisplayMode] = []

  @objc(emitOnDisplayModeWillChangeFrom:to:)
  func displayModeWillChange(from: Int, to: Int) -> Bool {
    if listening {
      displayModes.append(UISplitViewController.DisplayMode(rawValue: to)!)
    }
    return listening
  }

  @objc func emitOnCollapse() -> Bool { listening }
  @objc func emitOnExpand() -> Bool { listening }
  @objc func emitOnHideInspector() -> Bool { listening }
}
