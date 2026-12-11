#if targetEnvironment(macCatalyst)
import XCTest

/// Several windows (`modules/windows`, `hooks/useWindow`): each window is a React root of its own on the one JS
/// runtime, and what reaches every root (menu commands, links, the semester sheet) acts only in the window it's for.
/// Maestro can't open a second window, so the iPad has no flow for this.
@MainActor
final class WindowsUITests: LearnXUITestCase {
  /// Leaves one window, as the other tests expect (`closeOtherWindows`).
  override func tearDown() async throws {
    if app != nil {
      closeOtherWindows()
    }
    try await super.tearDown()
  }

  func testOpensWindowsAndSendsCommandsToTheFrontOne() throws {
    try open(tab: "tab-notices")
    try open(card: "notice-card", "MOCK_NOTICE", detail: "notice-detail")

    // New Window opens on Today, beside the notice.
    try openNewWindow()
    try waitFor(windows: 2)
    let first = window(showing: "notice-detail")
    try waitForSidebars()

    // ⌘F opens Search in the front window only: the new one, then the first once it's clicked.
    try search(inFirst: false, first)
    try bringToFront(first)
    try search(inFirst: true, first)

    // A card's Open in New Window opens a third window on that item.
    first.descendants(matching: .any)["tab-assignments"].click()
    try wait(card("assignment-card", "MOCK_ASSIGNMENT"), "the assignment", 10).rightClick()
    try menuItem("T_openInNewWindow").click()
    try waitFor(windows: 3)
    _ = try wait(windows.containing(.any, identifier: "assignment-detail").firstMatch, "a window on the assignment", 30)
  }

  /// While an earlier semester is shown, Not Found (as for an item of the current semester) offers the semesters in a
  /// sheet. In the first window, which a second window opened after: a ref every window shared followed the last.
  func testOpensTheSemesterSheetInItsWindow() throws {
    try openSetting("settings-semester", page: "semester-selection")
    // The latest semester is listed first.
    let semesters = app.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier MATCHES %@", "semester-\\d.*"))
    XCTAssertTrue(semesters.element(boundBy: 1).waitForExistence(timeout: 10), "fewer than two semesters")
    let latest = semesters.element(boundBy: 0).identifier
    let earlier = semesters.element(boundBy: 1).identifier
    element(id: earlier).click()
    try waitFor(selected: earlier, in: app)

    // Not Found in this window (a notice no semester has), then a second window, which mounts after it.
    try open(tab: "tab-notices")
    try openInWorkspace(XCTUnwrap(URL(string: "learnx://notice/no-such-notice")))
    try waitFor(id: "not-found", timeout: 15)
    try openNewWindow()
    try waitFor(windows: 2)
    let first = window(showing: "not-found")
    try waitForSidebars()

    try bringToFront(first)
    let switchSemester = first.buttons.matching(predicate("T_switchSemester", "==", ["label", "title"])).firstMatch
    try wait(switchSemester, "Switch Semester", 10).click()
    let sheet = first.sheets.firstMatch
    _ = try wait(sheet.descendants(matching: .any)["semester-selection"], "the semesters in the first window", 10)
    XCTAssertEqual(windowsWithSheets, 1, "the semesters opened in the other window too")

    // Puts the latest semester back, which closes the sheet: Not Found then offers nothing.
    sheet.descendants(matching: .any)[latest].click()
    waitForAbsence(switchSemester, "Switch Semester")
  }

  /// With "Close windows when quitting an application" off, quitting and opening learnX again brings back the windows
  /// that were open, where they were, and not one closed before quitting (`ClosedWindows` in modules/windows).
  func testBringsBackTheWindowsLeftOpenWhenQuittingKeepsThem() throws {
    try openTwoWindows(quitAlwaysKeepsWindows: true)
    try quitAndOpenAgain()
    try waitFor(windows: 2)
    try waitForSidebars()
    _ = try wait(window(showing: "notice-detail"), "the window on the notice", 30)

    try wait(windows.element(boundBy: 0).buttons["_XCUI:CloseWindow"], "the close button", 5).click()
    try waitFor(windows: 1)
    try quitAndOpenAgain()
    try waitForNoOtherWindow("the closed window came back")
  }

  /// With "Close windows when quitting an application" on (the Mac's default), opening learnX again after quitting
  /// opens one window, afresh.
  func testOpensOneWindowAfreshWhenQuittingClosesThem() throws {
    try openTwoWindows(quitAlwaysKeepsWindows: false)
    try quitAndOpenAgain()
    try waitForNoOtherWindow("quitting kept the windows")
    XCTAssertFalse(window(showing: "notice-detail").exists, "the window came back on the notice")
  }

  /// The app menu's Quit and Keep Windows (⌥⌘Q) keeps the windows that the setting would close.
  func testQuitAndKeepWindowsBringsThemBack() throws {
    try openTwoWindows(quitAlwaysKeepsWindows: false)
    try quitAndOpenAgain(modifierFlags: [.command, .option])
    try waitFor(windows: 2)
    try waitForSidebars()
    _ = try wait(window(showing: "notice-detail"), "the window on the notice", 30)
  }

  // MARK: - Windows

  /// Launches with "Close windows when quitting an application" off (`quitAlwaysKeepsWindows`) or on, and opens a
  /// notice in the first window and a second window beside it.
  private func openTwoWindows(quitAlwaysKeepsWindows: Bool) throws {
    try launch(["NSQuitAlwaysKeepsWindows": quitAlwaysKeepsWindows ? "YES" : "NO"])
    try waitFor(id: "tab-notices", timeout: 60).click()
    try open(card: "notice-card", "MOCK_NOTICE", detail: "notice-detail")
    try openNewWindow()
    try waitFor(windows: 2)
    try waitForSidebars()
  }

  /// ⌘Q (or ⌥⌘Q, Quit and Keep Windows), then opens learnX again as the Dock would, leaving the windows it restores
  /// open.
  private func quitAndOpenAgain(modifierFlags: XCUIElement.KeyModifierFlags = .command) throws {
    app.typeKey("q", modifierFlags: modifierFlags)
    XCTAssertTrue(app.wait(for: .notRunning, timeout: 5), "learnX didn't quit within 5 s")
    app.launch()
    try waitFor(id: "tab-notices", timeout: 60)
  }

  /// Fails if a second window opens: the windows UIKit restores connect with the first one, so any would be back by
  /// now.
  private func waitForNoOtherWindow(_ message: String) throws {
    let reopened = expectation(for: NSPredicate(format: "count > 1"), evaluatedWith: windows)
    reopened.isInverted = true
    XCTAssertEqual(XCTWaiter().wait(for: [reopened], timeout: 3), .completed, message)
  }

  private func waitFor(windows count: Int) throws {
    let opened = expectation(for: NSPredicate(format: "count == %d", count), evaluatedWith: windows)
    if XCTWaiter().wait(for: [opened], timeout: 15) != .completed {
      XCTFail("\(count) windows didn't open\n\(app.debugDescription)")
    }
  }

  /// The window that has the element `id` in it.
  private func window(showing id: String) -> XCUIElement {
    windows.containing(.any, identifier: id).firstMatch
  }

  /// How many windows show a sheet (Search, the semesters).
  private var windowsWithSheets: Int {
    windows.allElementsBoundByIndex.filter { $0.sheets.firstMatch.exists }.count
  }

  /// Waits for every window's sidebar: each window draws the app.
  private func waitForSidebars() throws {
    for window in windows.allElementsBoundByIndex {
      _ = try wait(window.descendants(matching: .any)["tab-notices"], "the sidebar in \(window)", 30)
    }
  }

  /// ⌘F shows Search in one window only, the first or the other one, then closes it.
  private func search(inFirst: Bool, _ first: XCUIElement) throws {
    app.typeKey("f", modifierFlags: .command)
    _ = try wait(app.sheets.searchFields.firstMatch, "Search", 10)
    XCTAssertEqual(windowsWithSheets, 1, "Search opened in more than one window")
    XCTAssertEqual(first.sheets.firstMatch.exists, inFirst, "Search opened in the wrong window")
    try close()
    waitForAbsence(app.sheets.firstMatch, "Search")
  }

  /// Brings `window` to the front by clicking its title bar where no other window covers it, as a person would, then
  /// clicks its sidebar (the window clicked in becomes the target). XCUITest counts an element under another of the
  /// app's windows as hittable, so clicking the sidebar first could land on the window in front.
  private func bringToFront(_ window: XCUIElement) throws {
    let frame = window.frame
    // The others' frames: this window's, once. A window right over this one covers it all.
    var others = windows.allElementsBoundByIndex.map(\.frame)
    others.remove(at: try XCTUnwrap(others.firstIndex(of: frame)))
    // Along the title bar, right to left, clear of the window's own buttons on the left.
    let titleBar = stride(from: frame.maxX - 20, to: frame.minX + 120, by: -40).map {
      CGPoint(x: $0, y: frame.minY + 8)
    }
    let point = try XCTUnwrap(
      titleBar.first { point in !others.contains { $0.contains(point) } },
      "the other windows cover \(window)'s title bar"
    )
    window.coordinate(withNormalizedOffset: .zero)
      .withOffset(CGVector(dx: point.x - frame.minX, dy: point.y - frame.minY))
      .click()
    window.descendants(matching: .any)["tab-notices"].click()
  }

  /// File › New Window: UIKit's own item for an app with several windows, in the language the app runs in.
  private func openNewWindow() throws {
    try wait(app.menuBars.menuBarItems["com.apple.menu.file"], "the File menu", 5).click()
    let newWindow = app.menuItems.matching(NSPredicate(format: "title IN %@", ["New Window", "新建窗口"])).firstMatch
    try wait(newWindow, "New Window", 5).click()
  }

  private func waitFor(selected id: String, in parent: XCUIElement) throws {
    let row = parent.descendants(matching: .any)[id]
    let selected = expectation(for: NSPredicate(format: "selected == true"), evaluatedWith: row)
    if XCTWaiter().wait(for: [selected], timeout: 5) != .completed {
      XCTFail("\(id) isn't chosen\n\(app.debugDescription)")
    }
  }
}
#endif
