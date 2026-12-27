#if targetEnvironment(macCatalyst)
import XCTest

/// learnX in the menu bar (`modules/menubar`): closing the last window keeps it running there, its item opens a window
/// again and quits it. Open at Login isn't run here, since it would add the app to the Mac's login items; its logic is
/// tested in the module.
@MainActor
final class MenuBarUITests: LearnXUITestCase {
  func testKeepsRunningInTheMenuBarWithNoWindow() throws {
    try waitFor(id: "tab-notices")
    let item = try wait(statusItem, "the menu bar item", 10)

    // Closing the last window leaves learnX running, in the menu bar only. Leaving the Dock lays the menu bar out
    // again, and learnX's item has no accessibility element for the moment it takes to apply its new layout.
    try wait(windows.element(boundBy: 0).buttons["_XCUI:CloseWindow"], "the close button", 5).click()
    waitForAbsence(windows.firstMatch, "the window")
    XCTAssertNotEqual(app.state, .notRunning)
    XCTAssertTrue(item.waitForExistence(timeout: 5), "the menu bar item went away")

    // Open learnX brings a window back.
    item.click()
    try itemMenu("T_trayOpen").click()
    try waitFor(id: "tab-notices", timeout: 30)

    // Quit learnX ends it at once, as quitting any Mac app does.
    item.click()
    try itemMenu("T_trayQuit").click()
    XCTAssertTrue(app.wait(for: .notRunning, timeout: 5), "learnX didn't quit within 5 s")
  }

  /// Quitting from the menu bar item with no window open leaves none to bring back: opening learnX again opens one,
  /// even with "Close windows when quitting an application" off.
  func testOpensAWindowAfterQuittingWithNoneOpen() throws {
    try launch(["NSQuitAlwaysKeepsWindows": "YES"])
    try waitFor(id: "tab-notices", timeout: 60)
    let item = try wait(statusItem, "the menu bar item", 10)
    try wait(windows.element(boundBy: 0).buttons["_XCUI:CloseWindow"], "the close button", 5).click()
    waitForAbsence(windows.firstMatch, "the window")

    item.click()
    try itemMenu("T_trayQuit").click()
    XCTAssertTrue(app.wait(for: .notRunning, timeout: 5), "learnX didn't quit within 5 s")
    app.launch()
    try waitFor(id: "tab-notices", timeout: 60)
    XCTAssertEqual(windows.count, 1)
  }

  /// Opened as a login item (`-launchHidden YES` does as Open at Login would), learnX starts React Native with no
  /// window, shows its menu bar item, and opens a window on what's logged in when asked. XCUITest launches it in
  /// front, as macOS opens a login item that isn't set to be hidden.
  func testOpensAWindowAfterStartingHidden() throws {
    try launch(["launchHidden": "YES"])
    let item = try wait(statusItem, "the menu bar item", 30)
    XCTAssertEqual(windows.count, 0, "a window opened at launch")
    item.click()
    try itemMenu("T_trayOpen").click()
    try waitFor(id: "tab-notices", timeout: 30)
    XCTAssertEqual(windows.count, 1)
  }

  /// Check for New Content syncs with no window open (`runInMenuBar` in `services/background`): the emulated server
  /// publishes a notice once learnX leaves the foreground, as closing its last window does (`-mockNewNotice`), the sync
  /// saves it, and the next launch, offline, shows it from what the sync saved. New notices aren't notified about by
  /// default, so nothing reaches the Mac's notification center.
  func testChecksForNewContentWithNoWindow() throws {
    try launch(["mockNewNotice": "true"])
    try waitFor(id: "tab-notices", timeout: 60)
    try open(tab: "tab-notices")
    try wait(card("notice-card", "MOCK_NOTICE"), "the notices", 15)
    XCTAssertFalse(card("notice-card", "MOCK_NEW_NOTICE").exists, "the new notice was there at launch")
    let item = try wait(statusItem, "the menu bar item", 10)
    try wait(windows.element(boundBy: 0).buttons["_XCUI:CloseWindow"], "the close button", 5).click()
    waitForAbsence(windows.firstMatch, "the window")

    clickWithoutActivating(item)
    clickWithoutActivating(try itemMenu("T_trayCheckForNewContent"))
    XCTAssertEqual(windows.count, 0, "a window opened")
    // Nothing shows a sync with no window; the mock server answers at once, and App Nap can delay the run a little.
    sleep(10)

    try launch(["mockFailure": "offline"])
    try waitFor(id: "tab-notices", timeout: 60)
    try open(tab: "tab-notices")
    try wait(card("notice-card", "MOCK_NEW_NOTICE"), "the notice the sync found", 15)
  }

  /// The app's item in the menu bar, named learnX for VoiceOver (`ios/MacMenuBar`).
  private var statusItem: XCUIElement {
    app.statusItems.matching(NSPredicate(format: "label == %@", "learnX")).firstMatch
  }

  /// Clicks `element` of learnX through another app (Finder), as a person's click does: XCUITest brings the app an
  /// element belongs to in front before clicking it, which opens a window when learnX has none.
  private func clickWithoutActivating(_ element: XCUIElement) {
    // Its frame needs its accessibility element, which the menu bar item lacks for a moment after the last window
    // closes.
    _ = element.waitForExistence(timeout: 5)
    let finder = XCUIApplication(bundleIdentifier: "com.apple.finder")
    let origin = finder.frame.origin
    let frame = element.frame
    finder.coordinate(withNormalizedOffset: .zero)
      .withOffset(CGVector(dx: frame.midX - origin.x, dy: frame.midY - origin.y))
      .click()
  }

  /// An item of the menu bar item's menu: the app menu has a Quit learnX of its own.
  private func itemMenu(_ name: String) throws -> XCUIElement {
    let item = statusItem.menuItems.matching(predicate(name, "BEGINSWITH", ["label", "title"])).firstMatch
    return try wait(item, "menu bar item's \(name)", 5)
  }
}
#endif
