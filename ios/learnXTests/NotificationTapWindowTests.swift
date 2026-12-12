internal import LearnXWindows
import Testing
import UIKit
import UserNotifications

@testable import learnX

/// A tap's response, with the window it brought forward. The system makes the real ones and offers no initializer, so
/// this one comes from an empty archive.
private final class TapResponse: UNNotificationResponse {
  nonisolated(unsafe) var scene: UIScene?

  override var targetScene: UIScene? { scene }

  static func make(scene: UIScene?) throws -> TapResponse {
    let archiver = NSKeyedArchiver(requiringSecureCoding: false)
    archiver.finishEncoding()
    let unarchiver = try NSKeyedUnarchiver(forReadingFrom: archiver.encodedData)
    unarchiver.requiresSecureCoding = false
    let response = try #require(TapResponse(coder: unarchiver))
    response.scene = scene
    return response
  }
}

@MainActor
@Suite(.serialized) struct NotificationTapWindowTests {
  let scene: UIWindowScene

  init() throws {
    scene = try #require(
      UIApplication.shared.connectedScenes.lazy.compactMap { $0 as? UIWindowScene }.first
    )
  }

  @Test func aTapMakesTheWindowItBroughtForwardTheTarget() throws {
    WindowTracker.setTarget("another window")
    defer { WindowTracker.setTarget(scene) }
    let handled = NotificationTapWindow().didReceive(try TapResponse.make(scene: scene)) {}
    #expect(WindowTracker.targetWindowId == scene.session.persistentIdentifier)
    #expect(!handled, "expo-notifications still sends the tap to JS")
  }

  @Test func aTapThatBroughtNoWindowForwardKeepsTheTarget() throws {
    WindowTracker.setTarget("another window")
    defer { WindowTracker.setTarget(scene) }
    _ = NotificationTapWindow().didReceive(try TapResponse.make(scene: nil)) {}
    #expect(WindowTracker.targetWindowId == "another window")
  }
}
