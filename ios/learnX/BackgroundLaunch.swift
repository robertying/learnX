import UIKit

/// iOS can launch the app in the background for a background sync without connecting a window, and React Native
/// otherwise starts only when a window connects, so the sync would never run. Such a launch starts React Native
/// without a window (`HiddenLaunch`); a window that connects later joins that runtime.
enum BackgroundLaunch {
  /// How long after launch to look for a window. UIKit connects the windows of a launch in the foreground right
  /// after the app delegate has finished launching, and the app's state reads as background until one is active,
  /// so the state alone doesn't tell the two launches apart at launch.
  static let wait: Duration = .seconds(1)

  /// Whether the launch is one in the background with no window, going by what the app shows `wait` after launch.
  static func hasNoWindow(state: UIApplication.State, connectedScenes: Int) -> Bool {
    state == .background && connectedScenes == 0
  }
}
