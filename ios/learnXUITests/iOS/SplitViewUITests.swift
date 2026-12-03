#if !targetEnvironment(macCatalyst)
import XCTest

/// The tabs' split views on an iPad. A tab bar controller hands the safe area of its bar, at the top, down to the
/// columns of a split view in a tab; `patches/react-native-screens@4.30.1.patch` makes it do so when the split view
/// joins a tab that is already showing, and `patches/react-native-bottom-tabs@1.5.1.patch` when the tab bar moves
/// into the sidebar and back. Without them, the columns' bars were left under the tab bar. The screens patch also puts
/// the bars where a plain split view's are, 10 points below the tab bar. The bottom-tabs patch also keeps the choice
/// between the tab bar and the sidebar across tabs and launches.
@MainActor
final class SplitViewUITests: SimulatorUITestCase {
  private let listTabs = ["tab-notices", "tab-assignments", "tab-files", "tab-courses"]
  private let springBoard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

  override var onlyOn: (idiom: UIUserInterfaceIdiom, reason: String)? {
    (.pad, "the tab bar and the sidebar are an iPad's")
  }

  override func setUp() async throws {
    try await super.setUp()
    XCUIDevice.shared.orientation = .portrait
    // On an iPad set to Windowed Apps, the tests start from a window that fills the screen, as one does otherwise.
    if isWindowed() {
      try fillScreen()
    }
    try showTabBar()
  }

  override func tearDown() async throws {
    // The next test, and the next run, start in portrait with the tab bar (unless it was skipped before launching).
    if app != nil {
      XCUIDevice.shared.orientation = .portrait
      try? showTabBar()
    }
    try await super.tearDown()
  }

  func testColumnBarsStayBelowTheTabBarAcrossTabs() throws {
    try skipIfCollapsed()
    for tab in listTabs {
      try open(tab: tab)
      try waitForColumnBarsUnderTheTabBar("in \(tab)")
    }
  }

  func testColumnBarsFollowTheTabBarIntoTheSidebarAndBack() throws {
    try skipIfCollapsed()
    try open(tab: "tab-notices")
    let tabBarBottom = try tabBarBottom()
    try waitForColumnBarsUnderTheTabBar("at first")

    try toggleSidebar()
    // The bar moved into the sidebar, so the columns' bars go up to the top of the screen.
    try waitForColumnBars("up with the sidebar") { $0 < tabBarBottom }

    try toggleSidebar()
    try waitForColumnBarsUnderTheTabBar("again")

    // And in a tab first shown since.
    try open(tab: "tab-files")
    try waitForColumnBarsUnderTheTabBar("in another tab")
  }

  /// SwiftUI's TabView puts back the sidebar state it last saw on its next update, so it has to see the user's
  /// changes, every time and not only the first. In a narrow window the sidebar overlays the tab and closes on a tab
  /// tap, so this runs in landscape, where a full-screen window is wide enough for it to sit beside the tab.
  func testSidebarStateStaysAcrossTabs() throws {
    XCUIDevice.shared.orientation = .landscapeLeft
    try skipIfCollapsed()
    try showTabBar()
    try toggleSidebar()
    try expectSidebar(shown: true, across: ["tab-assignments", "tab-files"])
    try toggleSidebar()
    try expectSidebar(shown: false, across: ["tab-notices", "tab-courses"])
  }

  /// Toggled again soon after the last move, UIKit drops the move's animator, so the bottom-tabs patch keeps the choice
  /// as the move begins and hands the safe area over at the tab bar controller's layouts of the move. In landscape,
  /// where the sidebar sits beside the columns rather than over them.
  func testQuickTogglesMoveTheColumnBarsAndKeepTheLastChoice() throws {
    XCUIDevice.shared.orientation = .landscapeLeft
    try skipIfCollapsed()
    // UIKit may show the sidebar on turning to landscape.
    try showTabBar()
    try open(tab: "tab-files")
    let card = app.buttons.matching(identifier: "file-card").firstMatch
    try wait(card, "a file", 10).tap()
    try waitFor(id: "file-detail")
    let tabBarBottom = try tabBarBottom()
    try waitForColumnBarsUnderTheTabBar("at first")

    let showSidebar = try sidebarToggle()
    try toggleSidebar()
    let hideSidebar = try sidebarToggle()
    try toggleSidebar()

    // About a second from one toggle to the next, as a touch takes half of it.
    for (round, pause) in [0.3, 0.4, 0.5, 0.6].enumerated() {
      withoutWaitingForIdle {
        for _ in 1...2 {
          showSidebar.tap()
          Thread.sleep(forTimeInterval: pause)
          hideSidebar.tap()
          Thread.sleep(forTimeInterval: pause)
        }
        showSidebar.tap()
      }
      try waitForColumnBars("up with the sidebar after quick toggles (\(round))") { $0 < tabBarBottom }
      withoutWaitingForIdle {
        Thread.sleep(forTimeInterval: pause)
        hideSidebar.tap()
      }
      try waitForColumnBarsUnderTheTabBar("after quick toggles (\(round))")
    }

    // The choice is kept when the move is done, and the last move is closing the sidebar quickly after opening it.
    withoutWaitingForIdle {
      showSidebar.tap()
      Thread.sleep(forTimeInterval: 0.4)
      hideSidebar.tap()
    }
    try waitForColumnBarsUnderTheTabBar("after closing the sidebar quickly")
    app.terminate()
    app.launch()
    try waitFor(idMatching: "tab-.*", timeout: 30)
    XCTAssertFalse(isSidebarShown(), "the sidebar was open after a relaunch, though last closed")
  }

  func testSidebarChoiceSurvivesARelaunch() throws {
    try toggleSidebar()
    XCTAssertTrue(isSidebarShown())

    app.terminate()
    app.launch()
    try waitFor(idMatching: "tab-.*", timeout: 30)
    XCTAssertTrue(isSidebarShown(), "the sidebar was closed after a relaunch")

    try toggleSidebar()
    app.terminate()
    app.launch()
    try waitFor(idMatching: "tab-.*", timeout: 30)
    XCTAssertFalse(isSidebarShown(), "the sidebar was open after a relaunch")
  }

  /// patches/react-native-screens@4.30.1.patch adds `maxCollapsedWidth`: a window no wider than it (744 points,
  /// `constants/SplitSizes.ts`) keeps the split collapsed, so a notice opens over the list, as on an iPhone. An iPad
  /// mini in portrait is that wide; wider, the notice shows beside the list.
  func testNarrowWindowOpensANoticeOverTheList() throws {
    guard isNarrow() else {
      throw XCTSkip("the window is wider than maxCollapsedWidth in portrait; run on an iPad mini")
    }
    try open(tab: "tab-notices")
    let card = app.buttons.matching(identifier: "notice-card").firstMatch
    try wait(card, "a notice", 10).tap()
    try waitFor(id: "notice-detail")
    let listHidden = expectation(for: NSPredicate(format: "isHittable == false"), evaluatedWith: card)
    wait(for: [listHidden], timeout: 5)

    XCUIDevice.shared.orientation = .landscapeLeft
    let listShown = expectation(for: NSPredicate(format: "isHittable == true"), evaluatedWith: card)
    wait(for: [listShown], timeout: 5)
    // The list is back on screen with the notice still open. (Frames and hittability of the notice come relative
    // to its column here, so they can't be compared with the list's.)
    try waitFor(id: "notice-detail")
  }

  /// A window between the compact width and maxCollapsedWidth keeps the split collapsed with the tab bar at the top,
  /// whether the window had the tab bar or the sidebar before. UIKit gives the space under the tab bar only to an
  /// expanded split's columns, so the react-native-screens patch gives it to a collapsed split, whose bar the tab bar
  /// covered, with the gap a plain split view's bar has. Needs an iPad set to Windowed Apps, whose window this resizes
  /// by its corner.
  func testColumnBarsStayBelowTheTabBarWhenTheWindowNarrows() throws {
    guard isWindowed() else {
      throw XCTSkip("the window can't be resized; run on an iPad set to Windowed Apps")
    }
    // Left filling the screen for what runs next.
    defer { try? fillScreen() }
    for sidebar in [false, true] {
      try fillScreen()
      try skipIfCollapsed()
      if isSidebarShown() != sidebar {
        try toggleSidebar()
      }
      try open(tab: "tab-files")
      // The sidebar can cover the list in portrait, with the file from the last round still open.
      let card = app.buttons.matching(identifier: "file-card").firstMatch
      if card.waitForExistence(timeout: 10), card.isHittable {
        card.tap()
      }
      try waitFor(id: "file-detail")

      // Regular width, as compact moves the tab bar to the bottom: about 680 points and wider in a window.
      try resizeWindow(to: 690...740)
      XCTAssertTrue(isNarrow(), "the window didn't narrow")
      XCTAssertLessThan(try tabBarBottom(), 120, "the tab bar isn't at the top")
      try waitForColumnBarsUnderTheTabBar("in a narrow window (sidebar before: \(sidebar))")
    }
  }

  /// In a narrow window the tab bar's sidebar opens over the tab and closes on a tab tap, and the tab bar comes back
  /// over the tab it opened without the move UIKit hands the safe area over after (plain UIKit apps leave that tab's
  /// bars under the tab bar too). The bottom-tabs patch hands it over again when the area under the tab bar changes.
  func testColumnBarsStayBelowTheTabBarAfterPickingATabInANarrowWindowsSidebar() throws {
    guard isWindowed() else {
      throw XCTSkip("the window can't be resized; run on an iPad set to Windowed Apps")
    }
    defer { try? fillScreen() }
    try resizeWindow(to: 690...740)
    XCTAssertTrue(isNarrow(), "the window didn't narrow")
    try open(tab: "tab-notices")
    try waitForColumnBarsUnderTheTabBar("in a narrow window")
    for tab in ["tab-assignments", "tab-files", "tab-courses", "tab-notices"] {
      try toggleSidebar()
      try open(tab: tab)
      let closed = expectation(for: NSPredicate { _, _ in !self.isSidebarShown() }, evaluatedWith: nil)
      wait(for: [closed], timeout: 5)
      try waitForColumnBarsUnderTheTabBar("after picking \(tab) in the sidebar")
    }
  }

  // MARK: - Steps

  /// Collapsed, a list's bar shares the tab bar's row, its title below it.
  private func skipIfCollapsed() throws {
    if isNarrow() {
      throw XCTSkip("the split is collapsed in a window this narrow")
    }
  }

  private func toggleSidebar() throws {
    let shown = isSidebarShown()
    try sidebarToggle().tap()
    let toggled = expectation(for: NSPredicate { _, _ in self.isSidebarShown() != shown }, evaluatedWith: nil)
    wait(for: [toggled], timeout: 5)
  }

  /// Where the system's toggle is now: "ToggleSideBar" in the tab bar, "ToggleSidebar" in the sidebar.
  private func sidebarToggle() throws -> XCUICoordinate {
    try waitFor(idMatching: "ToggleSide[Bb]ar")
    let toggle = app.buttons.matching(NSPredicate(format: "identifier MATCHES %@", "ToggleSide[Bb]ar"))
      .allElementsBoundByIndex.first { $0.isHittable }
    let frame = try XCTUnwrap(toggle, "no sidebar toggle on screen").frame
    return app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: frame.midX, dy: frame.midY))
  }

  private func expectSidebar(shown: Bool, across tabs: [String]) throws {
    for tab in tabs {
      try open(tab: tab)
      // The tab renders, and the tab view updates, after the tap.
      let changed = expectation(for: NSPredicate { _, _ in self.isSidebarShown() != shown }, evaluatedWith: nil)
      changed.isInverted = true
      wait(for: [changed], timeout: 3)
    }
  }

  private func showTabBar() throws {
    if isSidebarShown() {
      try toggleSidebar()
    }
  }

  /// The app's window in SpringBoard (Windowed Apps), in screen points.
  private func windowFrame() throws -> CGRect {
    let card = springBoard.otherElements.matching(
      NSPredicate(format: "identifier BEGINSWITH %@", "card:io.robertying.learnX:")
    ).firstMatch
    return try wait(card, "the app's window", 5).frame
  }

  /// Fills the screen with the window, by the green one of its window controls.
  private func fillScreen() throws {
    if try windowFrame().width >= springBoard.windows.firstMatch.frame.width {
      return
    }
    // The controls show as a button until tapped, which shows the close, minimize and zoom buttons in its place.
    let zoom = springBoard.buttons["Zoom-button"]
    if !zoom.exists {
      try wait(springBoard.buttons["window-controls:io.robertying.learnX"], "the window controls", 5).tap()
    }
    try wait(zoom, "the zoom button", 5).tap()
    let filled = expectation(
      for: NSPredicate { _, _ in
        (try? self.windowFrame().width) == self.springBoard.windows.firstMatch.frame.width
      }, evaluatedWith: nil)
    wait(for: [filled], timeout: 5)
  }

  /// Drags the window's bottom-right corner until the window's width is in `widths`. SpringBoard resizes a window
  /// around its center or from its corner, depending on where it is, so the drags are scaled by how the last one did.
  private func resizeWindow(to widths: ClosedRange<CGFloat>) throws {
    let target = (widths.lowerBound + widths.upperBound) / 2
    var scale: CGFloat = 1
    for _ in 1...5 {
      let frame = try windowFrame()
      if widths.contains(frame.width) {
        return
      }
      let offset = (target - frame.width) * scale
      // The grabber is centered on the corner.
      drag(from: CGPoint(x: frame.maxX - 14, y: frame.maxY - 14), by: CGVector(dx: offset, dy: 0))
      let resized = expectation(
        for: NSPredicate { _, _ in (try? self.windowFrame().width) != frame.width }, evaluatedWith: nil)
      _ = XCTWaiter().wait(for: [resized], timeout: 3)
      let change = try windowFrame().width - frame.width
      if abs(change) > 1 {
        scale = min(max(offset / change, 0.25), 2)
      }
    }
    XCTFail("the window is \(try windowFrame().width) wide, not in \(widths)")
  }

  private func drag(from point: CGPoint, by offset: CGVector) {
    let start = springBoard.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: point.x, dy: point.y))
    start.press(forDuration: 0.3, thenDragTo: start.withOffset(offset), withVelocity: .slow, thenHoldForDuration: 0.3)
  }

  /// XCUITest waits for the app to go idle, its animations included, before each touch, so its touches come at most
  /// about once a second and a half. A person's can come sooner: this skips the wait while `body` runs.
  private func withoutWaitingForIdle(_ body: () -> Void) {
    let selector = NSSelectorFromString("_waitForQuiescenceAsPreEvent:")
    guard let method = class_getInstanceMethod(XCUIApplication.self, selector) else {
      XCTFail("XCUIApplication no longer has \(selector)")
      return
    }
    let skip: @convention(block) (AnyObject, Bool) -> Void = { _, _ in }
    let original = method_setImplementation(method, imp_implementationWithBlock(skip))
    defer { method_setImplementation(method, original) }
    body()
  }

  // MARK: - Queries

  /// Whether the app runs in a window SpringBoard can resize (Windowed Apps).
  private func isWindowed() -> Bool {
    springBoard.otherElements["resize-grabber"].exists
  }

  /// At most maxCollapsedWidth (744 points, `constants/SplitSizes.ts`) wide.
  private func isNarrow() -> Bool {
    app.windows.firstMatch.frame.width <= 744
  }

  /// The sidebar lists the tabs as rows; the tab bar has them as buttons.
  private func isSidebarShown() -> Bool {
    app.cells.matching(identifier: "tab-notices").allElementsBoundByIndex.contains { $0.isHittable }
  }

  /// The bottom of the tab bar at the top of the screen: of the smallest element around its buttons, which are inset
  /// in it.
  private func tabBarBottom() throws -> CGFloat {
    let tab = app.buttons.matching(identifier: "tab-notices").allElementsBoundByIndex.first { $0.isHittable }
    let button = try XCTUnwrap(tab, "no tab bar").frame
    let bar = app.otherElements.containing(.button, identifier: "tab-notices").allElementsBoundByIndex
      .map(\.frame)
      .filter { $0.contains(button) }
      .min { $0.height < $1.height }
    return try XCTUnwrap(bar, "nothing around the tab bar's buttons").maxY
  }

  /// The tops of the bars of the selected tab's columns (the sidebar's own bar has no identifier), from one snapshot
  /// of the app, so a bar that goes away during a move can't fail the query.
  private func columnBarTops() -> [CGFloat] {
    guard let root = try? app.snapshot() else {
      return []
    }
    var tops: [CGFloat] = []
    var pending = [root]
    while let snapshot = pending.popLast() {
      if snapshot.elementType == .navigationBar, !snapshot.identifier.isEmpty, !snapshot.frame.isEmpty {
        tops.append(snapshot.frame.minY)
      }
      pending += snapshot.children
    }
    return tops
  }

  /// Waits until the column bars sit where a plain split view's do: 10 points below the tab bar, a gap UIKit has no API
  /// for.
  private func waitForColumnBarsUnderTheTabBar(_ what: String) throws {
    let expected = try tabBarBottom() + 10
    try waitForColumnBars("at \(expected), 10 points below the tab bar \(what)") { abs($0 - expected) <= 1 }
  }

  /// Waits until every column bar's top passes `check`, and fails with where they are if they don't.
  private func waitForColumnBars(_ what: String, _ check: @escaping (CGFloat) -> Bool) throws {
    let placed = expectation(
      for: NSPredicate { _, _ in
        let tops = self.columnBarTops()
        return !tops.isEmpty && tops.allSatisfy(check)
      }, evaluatedWith: nil)
    let result = XCTWaiter().wait(for: [placed], timeout: 5)
    XCTAssertEqual(result, .completed, "column bars not \(what): tops at \(columnBarTops())")
  }
}
#endif
