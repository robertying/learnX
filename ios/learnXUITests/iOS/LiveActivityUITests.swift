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
  /// Minutes, the shortest time an activity shows before a class (`helpers/classActivities.ts`).
  private let shortest = "2"

  /// The class reminder settings the test found, once it has changed them.
  private var found: (on: Bool, minutes: String?)?

  override var onlyOn: (idiom: UIUserInterfaceIdiom, reason: String)? {
    (.phone, "an iPad has no Dynamic Island; the iPhone is enough")
  }

  /// Long enough to log in and change the settings before the first activity's time, two minutes before the class.
  override var launchOptions: [String: String] { ["mockClassStartsIn": "4"] }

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
    try wait(island(showing: room), "the island before the class", 200)
    pullDownLockScreen()
    try allowLiveActivities()
    try checkCard(labeled: "下一节课")

    // At the class's start, the second activity takes the first one's place.
    try checkCard(labeled: "正在上课", timeout: 200)
    XCUIDevice.shared.press(.home)
    try wait(island(showing: "正在上课"), "the island during the class", 10)
    XCTAssertFalse(island(showing: room).exists, "the island still shows the activity before the class")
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

  private func setMinutes(_ minutes: String) throws {
    let field = try minutesField()
    // At its end, where the cursor then is.
    field.coordinate(withNormalizedOffset: CGVector(dx: 0.98, dy: 0.5)).tap()
    let old = field.value as? String ?? ""
    field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: old.count) + minutes)
    try waitForValue(minutes, of: field)
  }

  private func pullDownLockScreen() {
    let top = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0))
    top.press(forDuration: 0.1, thenDragTo: springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.9)))
  }

  /// The first card an app shows asks whether it may show them, over the dimmed card.
  private func allowLiveActivities() throws {
    try wait(cards.firstMatch, "the card", 10)
    let allow = springboard.buttons.matching(NSPredicate(format: "label IN %@", ["Allow", "允许"])).firstMatch
    if allow.waitForExistence(timeout: 2) {
      allow.tap()
    }
  }

  /// Waits for the card with `label`, the class's course and room, and keeps a screenshot of it.
  private func checkCard(labeled label: String, timeout: TimeInterval = 10) throws {
    let card = cards.containing(NSPredicate(format: "label CONTAINS %@", label)).firstMatch
    try wait(card, "the card with \(label)", timeout)
    for text in [course, room] {
      XCTAssertTrue(
        card.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch.exists,
        "the card with \(label) doesn't show \(text)")
    }
    XCTAssertEqual(cards.count, 1, "more than one card shows")
    let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    attachment.name = label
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
