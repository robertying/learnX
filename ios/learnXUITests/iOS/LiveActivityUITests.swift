#if !targetEnvironment(macCatalyst)
import XCTest

/// A class's Live Activity (`widgets/ClassActivity`) as the widget extension draws it: in the Dynamic Island over the
/// Home Screen and on the Lock Screen, which looks the same pulled down over an unlocked phone. iOS starts one by its
/// own clock, so a launch with `-mockClassStartsIn` puts a class a few minutes ahead (`services/launchOptions.ts`).
/// Whether the island opens by itself isn't checked: that's up to iOS, and the simulator and an iPhone differ.
@MainActor
final class LiveActivityUITests: SimulatorUITestCase {
  /// The class the option adds (`setMockClassStartsIn` in `data/mockSource.ts`).
  private let course = "量子与统计"
  private let room = "6A118"
  /// The one `-mockClassCount 2` adds with it.
  private let secondCourse = "通信与网络"
  /// Minutes, the shortest time an activity shows before a class (`helpers/classActivities.ts`).
  private let shortest = "2"

  /// How long an activity may take to come: the class starts within four minutes (`launchOptions`), and the card before
  /// it can show as soon as class reminders are on.
  private let untilClass: TimeInterval = 260

  /// The class reminder settings the test found, once it has changed them.
  private var found: (on: Bool, minutes: String?)?

  override var onlyOn: (idiom: UIUserInterfaceIdiom, reason: String)? {
    (.phone, "an iPad has no Dynamic Island; the iPhone is enough")
  }

  /// Long enough to log in and change the settings before the first activity's time, two minutes before the class.
  override var launchOptions: [String: String] {
    ["mockClassStartsIn": "4", "mockClassCount": name.contains("TwoClasses") ? "2" : "1"]
  }

  override func setUp() async throws {
    guard #available(iOS 26.0, *) else {
      throw XCTSkip("iOS schedules Live Activities from iOS 26 on")
    }
    // Waits for the class to start.
    executionTimeAllowance = 600
    try await super.setUp()
  }

  override func tearDown() async throws {
    if found != nil {
      try restoreSettings()
    }
    try await super.tearDown()
  }

  func testAClassShowsBeforeAndDuringItInTheIslandAndOnTheLockScreen() throws {
    try refreshTimetable()
    try turnOnClassReminders()
    XCUIDevice.shared.press(.home)

    // Its room, then the time left.
    try wait(island(showing: room), "the island before the class", untilClass)
    pullDownLockScreen()
    try allowLiveActivities()
    try checkCard(labeled: "下一节课")

    // At the class's start, the second activity takes the first one's place.
    try checkCard(labeled: "正在上课", timeout: untilClass)
    XCUIDevice.shared.press(.home)
    try wait(island(showing: "正在上课"), "the island during the class", 10)
    XCTAssertFalse(island(showing: room).exists, "the island still shows the activity before the class")
  }

  /// They share the card before them, then have one each, as they end apart.
  func testTwoClassesThatStartTogetherAllShow() throws {
    try refreshTimetable()
    try turnOnClassReminders()
    try open(tab: "tab-today")
    for name in [course, secondCourse] {
      try wait(
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", name)).firstMatch,
        "\(name) in Today", 10)
    }
    keepScreenshot(named: "今天")
    XCUIDevice.shared.press(.home)

    try wait(island(showing: room), "the island before the classes", untilClass)
    keepScreenshot(named: "灵动岛")
    pullDownLockScreen()
    try allowLiveActivities()
    let shared = try checkCard(labeled: "下一节课")
    XCTAssertTrue(shows(shared, secondCourse), "the card doesn't show the second class")

    try checkCard(labeled: "正在上课", count: 2, timeout: untilClass)
    try wait(
      cards.containing(NSPredicate(format: "label CONTAINS %@", secondCourse)).firstMatch,
      "the second class's card", 10)
  }

  // MARK: - Steps

  /// Fetches this week and the next again: a timetable saved by an earlier launch doesn't have the class.
  private func refreshTimetable() throws {
    try open(tab: "tab-today")
    try waitFor(id: "today-schedule", timeout: 30).tap()
    let top = try waitFor(id: "schedule").coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
    top.press(forDuration: 0.1, thenDragTo: top.withOffset(CGVector(dx: 0, dy: 350)))
  }

  private func turnOnClassReminders() throws {
    try openNotificationSettings()
    let toggle = try classReminders()
    let on = toggle.value as? String == "1"
    found = (on, nil)
    if !on {
      toggle.tap()
      allowNotificationsIfAsked()
    }
    found?.minutes = try minutesField().value as? String
    try setMinutes(shortest)
  }

  /// Launches the app without the class and puts the settings back, which ends the activities.
  private func restoreSettings() throws {
    guard let found else { return }
    app.terminate()
    if let option = app.launchArguments.firstIndex(of: "-mockClassStartsIn") {
      app.launchArguments.removeSubrange(option...option + 1)
    }
    app.launch()
    try waitFor(idMatching: "tab-.*", timeout: 60)
    try refreshTimetable()
    try openNotificationSettings()
    let toggle = try classReminders()
    // Off already when the test failed before it was on.
    if toggle.value as? String == "1" {
      if let minutes = found.minutes {
        try setMinutes(minutes)
      }
      if !found.on {
        toggle.tap()
        try waitForValue("0", of: toggle)
      }
    }
    self.found = nil
  }

  /// Then lets go of the field: a simulator that shows the keyboard on screen has it over the tab bar.
  private func setMinutes(_ minutes: String) throws {
    let field = try minutesField()
    // At its end, where the cursor then is.
    field.coordinate(withNormalizedOffset: CGVector(dx: 0.98, dy: 0.5)).tap()
    let old = field.value as? String ?? ""
    field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: old.count) + minutes)
    try waitForValue(minutes, of: field)
    try wait(app.navigationBars.buttons["完成"], "Done in the header", 10).tap()
  }

  private func pullDownLockScreen() {
    let top = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0))
    top.press(forDuration: 0.1, thenDragTo: springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.9)))
  }

  /// The first card an app shows asks whether it may show them, over the dimmed card, and a later one whether it may
  /// go on.
  private func allowLiveActivities() throws {
    try wait(cards.firstMatch, "the card", 10)
    let allow = springboard.buttons.matching(
      NSPredicate(format: "label IN %@", ["Allow", "允许", "Always Allow", "始终允许"])
    ).firstMatch
    if allow.waitForExistence(timeout: 2) {
      allow.tap()
    }
  }

  /// Waits for the card with `label`, the class's course and room, and keeps a screenshot of it. iOS stacks more than
  /// one, with the ones behind left out of the query until a tap spreads them.
  @discardableResult
  private func checkCard(labeled label: String, count: Int = 1, timeout: TimeInterval = 10) throws -> XCUIElement {
    let labeled = cards.containing(NSPredicate(format: "label CONTAINS %@", label))
    try wait(labeled.firstMatch, "the card with \(label)", timeout)
    if count > 1 {
      keepScreenshot(named: "\(label)（叠放）")
      labeled.firstMatch.tap()
    }
    let card = labeled.containing(NSPredicate(format: "label CONTAINS %@", course)).firstMatch
    try wait(card, "the card of \(course)", 10)
    XCTAssertTrue(shows(card, room), "the card with \(label) doesn't show \(room)")
    let expected = expectation(for: NSPredicate(format: "count == %d", count), evaluatedWith: cards)
    XCTAssertEqual(XCTWaiter.wait(for: [expected], timeout: 10), .completed, "\(cards.count) cards show, not \(count)")
    keepScreenshot(named: label)
    return card
  }

  private func shows(_ card: XCUIElement, _ text: String) -> Bool {
    card.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch.exists
  }

  private func keepScreenshot(named name: String) {
    let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  // MARK: - Queries

  private func classReminders() throws -> XCUIElement {
    try wait(element(id: "notifications-classReminders").switches.firstMatch, "Class Reminders' switch", 10)
  }

  private func minutesField() throws -> XCUIElement {
    try wait(app.textFields["提前提醒（分钟）"].firstMatch, "the reminder time", 10)
  }

  /// The Live Activities on the Lock Screen.
  private var cards: XCUIElementQuery {
    springboard.descendants(matching: .any).matching(identifier: "activity-content-view")
  }

  /// The compact island, which reads what's at both its sides.
  private func island(showing text: String) -> XCUIElement {
    springboard.descendants(matching: .any).matching(
      NSPredicate(format: "identifier == 'regular.view' AND label CONTAINS %@", text)
    ).firstMatch
  }
}
#endif
