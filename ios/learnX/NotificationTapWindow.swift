internal import ExpoNotifications
internal import LearnXWindows
import UIKit
import UserNotifications

/// Makes the window a tapped notification brings forward the target (`WindowTracker`) before JS hears of the tap, so
/// the item opens where the person sees it. iPadOS picks that window itself, and nothing else tells the app: the tap
/// neither touches a window nor changes the key one, which would leave the item in the window last touched, out of
/// sight behind the one that came forward.
final class NotificationTapWindow: NotificationDelegate, Sendable {
  private static let shared = NotificationTapWindow()

  /// Call as the app launches, before React Native starts: expo-notifications calls its delegates in the order they
  /// were added, and its own sends the tap to JS.
  static func start() {
    NotificationCenterManager.shared.addDelegate(shared)
  }

  func didReceive(_ response: UNNotificationResponse, completionHandler: @escaping () -> Void) -> Bool {
    // The notification center calls its delegate on the main thread. A notification's action that runs in the
    // background brings no window forward.
    nonisolated(unsafe) let response = response
    MainActor.assumeIsolated {
      if let scene = response.targetScene {
        WindowTracker.setTarget(scene)
      }
    }
    // Left for expo-notifications to answer.
    return false
  }
}
