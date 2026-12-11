import ObjectiveC
import UIKit

/// Lets the Mac app quit at once. Mac Catalyst waits for the app's background tasks before it lets the app quit (for
/// up to 35 s), and Firebase Analytics begins one each time the app resigns active, which quitting does, then holds it
/// for up to 15 s. Nothing suspends a Mac app in the background, so that task keeps nothing running there and would
/// only hold up Quit: on the Mac it isn't started. Analytics keeps the events it hasn't sent and sends them later.
enum QuitWithoutWaiting {
  /// The background tasks the Mac doesn't start.
  static let skippedTasks: Set<String> = ["APMAnalyticsMeasurementBackgroundTask"]

  /// Call once as the app launches, before Firebase starts.
  static func install() {
    _ = skipTasks
  }

  private static let skipTasks: Void = {
    let selector = #selector(UIApplication.beginBackgroundTask(withName:expirationHandler:))
    guard let method = class_getInstanceMethod(UIApplication.self, selector) else {
      return
    }
    typealias Begin = @convention(c) (UIApplication, Selector, NSString?, (@convention(block) () -> Void)?) -> Int
    let begin = unsafeBitCast(method_getImplementation(method), to: Begin.self)
    let skipping: @convention(block) (UIApplication, NSString?, (@convention(block) () -> Void)?) -> Int = {
      application, name, expirationHandler in
      if let name, skippedTasks.contains(name as String) {
        return UIBackgroundTaskIdentifier.invalid.rawValue
      }
      return begin(application, selector, name, expirationHandler)
    }
    method_setImplementation(method, imp_implementationWithBlock(skipping))
  }()
}
