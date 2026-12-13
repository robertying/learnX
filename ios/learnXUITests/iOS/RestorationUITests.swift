#if !targetEnvironment(macCatalyst)
import XCTest

/// The open item comes back after the system ends the app in the background: the window's scene keeps the link of
/// what it shows (`services/windows`), and its restoration activity reopens it at the next launch.
@MainActor
final class RestorationUITests: SimulatorUITestCase {
  func testTheOpenItemComesBackAfterTheSystemEndsTheApp() throws {
    try open(tab: "tab-assignments")
    let card = app.buttons.matching(identifier: "assignment-card").firstMatch
    try wait(card, "an assignment", 30).tap()
    let detail = try waitFor(id: "assignment-detail")
    let title = detail.staticTexts.firstMatch.label
    XCTAssertFalse(title.isEmpty)

    // In the background, as the system finds it when it needs the memory.
    XCUIDevice.shared.press(.home)
    let left = expectation(
      for: NSPredicate(format: "state != %d", XCUIApplication.State.runningForeground.rawValue), evaluatedWith: app)
    wait(for: [left], timeout: 10)
    // UIKit asks the scene for its restoration activity as it leaves the foreground.
    sleep(2)
    app.terminate()
    app.launch()
    let restored = try waitFor(id: "assignment-detail", timeout: 30)
    XCTAssertEqual(restored.staticTexts.firstMatch.label, title, "another assignment came back")
  }
}
#endif
