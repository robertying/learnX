import UIKit

/// Lets a window closed on the Mac stay closed, as in any Mac app. Mac Catalyst keeps the scene session of a closed
/// window, and the next launch reconnects every session it kept, so the scene delegate destroys the session of each
/// window that disconnects, unless the app is terminating.
///
/// Quitting then follows AppKit. With "Close windows when quitting an application" on (the Mac's default), or Quit and
/// Close All Windows, AppKit closes the windows before the app terminates, so their sessions go too and the next launch
/// opens one window afresh. When it keeps them (the setting off, Quit and Keep Windows, logging out), they stay open
/// until the app terminates and come back as they were.
@MainActor public final class ClosedWindows: NSObject {
  public static let shared = ClosedWindows()

  private var started = false
  private var terminating = false

  /// Call once as the app launches, so it knows when the app terminates.
  public func start(notificationCenter: NotificationCenter = .default) {
    guard !started else {
      return
    }
    started = true
    notificationCenter.addObserver(
      self,
      selector: #selector(appWillTerminate(_:)),
      name: UIApplication.willTerminateNotification,
      object: nil
    )
  }

  /// Whether to destroy the session of a window that disconnected: it closed, unless the app is terminating.
  public func destroysSession() -> Bool {
    !terminating
  }

  @objc func appWillTerminate(_ notification: Notification) {
    terminating = true
  }
}
