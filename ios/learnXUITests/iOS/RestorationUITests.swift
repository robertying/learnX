#if !targetEnvironment(macCatalyst)
import XCTest

/// The open item comes back after the system ends the app in the background: the window's scene keeps the link of
/// what it shows (`services/windows`), and its restoration activity reopens it at the next launch.
@MainActor
final class RestorationUITests: SimulatorUITestCase {
  func testTheOpenItemComesBackAfterTheSystemEndsTheApp() throws {
    // When an app is ended in front, as each test ends it, iOS 17 forgets the window that opens next: open another.
    // On Today, so the saved link below can only be this run's.
    try open(link: "learnx://today")
    endInBackground(saved: "learnx://today")
    app.launch()
    try open(tab: "tab-assignments")
    let card = app.buttons.matching(identifier: "assignment-card").firstMatch
    try wait(card, "an assignment", 30).tap()
    let detail = try waitFor(id: "assignment-detail")
    let title = detail.staticTexts.firstMatch.label
    XCTAssertFalse(title.isEmpty)

    endInBackground(saved: "learnx://assignment/")
    app.launch()
    let restored = try waitFor(id: "assignment-detail", timeout: 30)
    XCTAssertEqual(restored.staticTexts.firstMatch.label, title, "another assignment came back")
  }

  /// Ends the app in the background, as the system does when it needs the memory, once UIKit has saved a window with a
  /// link that starts with `link`. It does so a moment after the app has left the foreground, and the app's state
  /// doesn't say when: iOS never suspends an app under test.
  private func endInBackground(saved link: String) {
    XCUIDevice.shared.press(.home)
    let saved = expectation(for: NSPredicate { _, _ in self.isSaved(link) }, evaluatedWith: nil)
    wait(for: [saved], timeout: 60)
    app.terminate()
  }

  /// Whether the restoration activity UIKit saved for one of learnX's windows has a link that starts with `link`. It
  /// keeps a file for each in the app's container, which a simulator has next to the test runner's.
  private func isSaved(_ link: String) -> Bool {
    let files = FileManager.default
    let containers = URL(filePath: NSHomeDirectory()).deletingLastPathComponent()
    let windows = ((try? files.contentsOfDirectory(at: containers, includingPropertiesForKeys: nil)) ?? [])
      .map { $0.appending(path: "Library/Saved Application State/io.robertying.learnX.savedState") }
      .flatMap { (try? files.contentsOfDirectory(at: $0, includingPropertiesForKeys: nil)) ?? [] }
    return windows.contains { window in
      guard let data = try? Data(contentsOf: window.appending(path: "data.data")),
        let state = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any]
      else {
        return false
      }
      let activity = state["CanvasRestorationUserActivityUserInfoDataKey"] as? Data
      return activity?.range(of: Data(link.utf8)) != nil
    }
  }
}
#endif
