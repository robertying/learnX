#if !targetEnvironment(macCatalyst)
import XCTest

/// `.maestro/13-notification-taps.yaml` on iOS, where Maestro can't reach the system's notifications: a tap on a
/// notification's banner over the app opens its item (`hooks/useNotificationTaps`). A launch with `-postNotification`
/// posts one once the lists have loaded (`services/launchOptions.ts`); its id is a mock notice's (checked by
/// `scripts/__tests__/e2eLinks.test.ts`). The flow's taps from the background and on a closed app aren't repeated
/// here: the app posts only while it runs in front, and XCUITest's taps on a notification in the notification center
/// don't open it.
@MainActor
final class NotificationTapsUITests: SimulatorUITestCase {
  private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  private let notice = "notice:26ef84e76d60efc1016d000000000001"

  override var onlyOn: (idiom: UIUserInterfaceIdiom, reason: String)? {
    (.phone, "notifications open the same way on an iPad; the iPhone is enough")
  }

  func testATapOnTheBannerOverTheAppOpensItsItem() throws {
    try allowNotifications()
    try relaunch(posting: notice)
    try banner().tap()
    try waitFor(id: "notice-detail", timeout: 15)
  }

  // MARK: - Steps

  /// Asks for the notification permission as Settings › Notifications does, by turning New Notices on, allows it in
  /// the system's alert, and turns New Notices off again. Once allowed, the alert doesn't come again.
  private func allowNotifications() throws {
    try open(tab: "tab-today")
    try wait(app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "设置")).firstMatch, "设置", 10).tap()
    try waitFor(id: "settings-notifications").tap()
    let toggle = try wait(element(id: "notifications-notices").switches.firstMatch, "New Notices' switch", 10)
    toggle.tap()
    let allow = springboard.alerts.buttons["允许"]
    if allow.waitForExistence(timeout: 5) {
      allow.tap()
    }
    let on = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == '1'"), object: toggle)
    XCTAssertEqual(XCTWaiter().wait(for: [on], timeout: 10), .completed, "New Notices didn't turn on")
    toggle.tap()
  }

  /// Launches the app again (logged in) to post the notification `spec` describes once the lists have loaded.
  private func relaunch(posting spec: String) throws {
    app.terminate()
    app.launchArguments += ["-postNotification", spec]
    app.launch()
    try waitFor(idMatching: "tab-.*", timeout: 60)
  }

  /// The banner of the new notice's notification, once it shows.
  private func banner() throws -> XCUIElement {
    try wait(
      springboard.descendants(matching: .any).matching(
        NSPredicate(format: "identifier == 'NotificationShortLookView' AND label CONTAINS %@", "新公告")
      ).firstMatch, "the notification's banner", 30)
  }
}
#endif
