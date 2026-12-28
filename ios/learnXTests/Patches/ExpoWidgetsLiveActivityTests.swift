import ActivityKit
import Foundation
import Synchronization
import Testing
import UIKit
import UserNotifications

@testable internal import ExpoWidgets

/// What patches/expo-widgets@58.0.35.patch adds to Live Activities, with ActivityKit itself: the tests run inside the
/// app, which may schedule them, and which starts `LiveActivitySuccession` as it launches.
@MainActor
@Suite(.serialized, .timeLimit(.minutes(2))) struct ExpoWidgetsLiveActivityTests {
  private let name = "LiveActivityTests"

  @Test func namesTheStatesJavaScriptKnows() {
    #expect(liveActivityStateName(.active) == "active")
    #expect(liveActivityStateName(.stale) == "stale")
    #expect(liveActivityStateName(.ended) == nil)
    #expect(liveActivityStateName(.dismissed) == nil)
  }

  @available(iOS 26.0, *)
  @Test func namesAScheduledOnePending() {
    #expect(liveActivityStateName(.pending) == "pending")
  }

  @available(iOS 26.0, *)
  @Test func aScheduledActivityIsPendingUntilItEnds() async throws {
    try await withFactory { factory in
      let props = #"{"courseName":"Quantum"}"#
      // Its methods run off the main actor, which JavaScript calls them from too.
      nonisolated(unsafe) let activity = try schedule(factory, props: props, in: 60 * 60)

      #expect(activity.getState() == "pending")
      #expect(activity.getProps() == props)
      #expect(try factory.getInstances().map(\.id) == [activity.id])

      try await activity.end(dismissalPolicy: .immediate, afterDate: nil, props: nil, contentDate: nil)
      try await wait(for: "the activity to be gone") { try factory.getInstances().isEmpty }
      #expect(activity.getState() == nil)
    }
  }

  @available(iOS 26.0, *)
  @Test func aStartedActivityEndsTheOneBeforeIt() async throws {
    try await withFactory { factory in
      let first = try await started { try schedule(factory, props: nil, in: 2) }
      // Scheduled only now, since iOS may start both at once when the first is late.
      let second = try await started { try schedule(factory, props: nil, in: 2) }
      try await wait(for: "the first to be gone") { try factory.getInstances().map(\.id) == [second.id] }
      #expect(first.getState() == nil)
      #expect(second.getState() == "active")
    }
  }

  @available(iOS 26.0, *)
  @Test func anActivityWithNoAlertStartsAtOnceInItsOwnPlace() async throws {
    try await withFactory { factory in
      let record = LiveActivityScheduleRecord()
      record.startDate = Date(timeIntervalSinceNow: -60)
      _ = try await started { try factory.schedule(props: nil, url: nil, staleDate: nil, schedule: record) }

      // Its own start, not this one's, decides which one stays.
      let next = try await started { try schedule(factory, props: nil, in: 2) }
      try await wait(for: "only the next one to be left") {
        try next.getState() == "active" && factory.getInstances().map(\.id) == [next.id]
      }
    }
  }

  @available(iOS 26.0, *)
  @Test func aStartedActivityClearsTheNotificationsItReplaces() async throws {
    let notifications = StandInNotifications(
      scheduled: ["class:a:backup", "class:b:backup"], delivered: ["class:a:reminder", "class:b:reminder"]
    )
    try await notifications.replacingTheSystems {
      try await withFactory { factory in
        _ = try await started { try schedule(factory, props: nil, in: 2, clearsNotifications: ["class:a:"]) }
        try await wait(for: "its notifications to be cleared") {
          notifications.scheduled == ["class:b:backup"] && notifications.delivered == ["class:b:reminder"]
        }
      }
    }
  }

  // MARK: - Steps

  /// Runs `body` with a factory of the tests' own, then ends every activity it made, also when it fails.
  private func withFactory(_ body: (LiveActivityFactory) async throws -> Void) async throws {
    // iOS takes a scheduled activity only from an app in the foreground.
    try await wait(for: "the app to be active") { UIApplication.shared.applicationState == .active }
    let factory = LiveActivityFactory(name: name, layout: "function () { return {}; }")
    let result: Result<Void, any Error>
    do {
      result = .success(try await body(factory))
    } catch {
      result = .failure(error)
    }
    for activity in Activity<LiveActivityAttributes>.activities where activity.content.state.name == name {
      await activity.end(nil, dismissalPolicy: .immediate)
    }
    WidgetsStorage.removeObject(forKey: "__expo_widgets_live_activity_\(name)_layout")
    try result.get()
  }

  private func schedule(
    _ factory: LiveActivityFactory, props: String?, in seconds: TimeInterval, clearsNotifications: [String] = []
  ) throws -> LiveActivity {
    var schedule = LiveActivityScheduleRecord()
    schedule.startDate = Date(timeIntervalSinceNow: seconds)
    schedule.alertTitle = "Test"
    schedule.alertBody = "Test"
    schedule.alertSound = "silence.wav"
    schedule.clearsNotifications = clearsNotifications
    return try factory.schedule(props: props, url: nil, staleDate: nil, schedule: schedule)
  }

  /// The activity `schedule` makes, once it has started. On a busy simulator, iOS can draw one that starts before
  /// it has its content, and ends it at once ("Activity was started but had no payload" in chronod's log), so it's made
  /// again.
  private func started(_ schedule: () throws -> LiveActivity) async throws -> LiveActivity {
    for _ in 1...5 {
      let activity = try schedule()
      try await wait(for: "it to start") { activity.getState() != "pending" }
      if activity.getState() == "active" {
        return activity
      }
    }
    throw LiveActivityDropped()
  }

  /// iOS can start an activity seconds late.
  private func wait(
    for what: Comment, timeout: Duration = .seconds(30), until condition: () throws -> Bool
  ) async throws {
    let deadline = ContinuousClock.now + timeout
    while try !condition() {
      try #require(ContinuousClock.now < deadline, "Timed out waiting for \(what)")
      try await Task.sleep(for: .milliseconds(100))
    }
  }
}

private struct LiveActivityDropped: Error, CustomStringConvertible {
  let description = "iOS ended every activity as it started"
}

/// The notifications the app has scheduled and delivered, kept here instead of by iOS: a simulator's notification
/// service can refuse every request ("Source is not authorized") or never answer, and has no way to deliver one at once.
@available(iOS 26.0, *)
private final class StandInNotifications: Sendable {
  private let identifiers: Mutex<(scheduled: [String], delivered: [String])>

  var scheduled: [String] { identifiers.withLock { $0.scheduled } }
  var delivered: [String] { identifiers.withLock { $0.delivered } }

  init(scheduled: [String], delivered: [String]) {
    identifiers = Mutex((scheduled, delivered))
  }

  /// Runs `body` with every `UNUserNotificationCenter` listing and removing these.
  @MainActor func replacingTheSystems(_ body: () async throws -> Void) async throws {
    // `@Sendable`, since the app calls them off the main actor.
    let getScheduled: @convention(block) @Sendable (AnyObject, ([UNNotificationRequest]) -> Void) -> Void = {
      _, completion in
      completion(self.scheduled.map(Self.request))
    }
    let getDelivered: @convention(block) @Sendable (AnyObject, ([UNNotification]) -> Void) -> Void = { _, completion in
      completion(self.delivered.map { DeliveredNotification.make(Self.request($0)) })
    }
    let removeScheduled: @convention(block) @Sendable (AnyObject, [String]) -> Void = { _, removed in
      self.identifiers.withLock { $0.scheduled.removeAll(where: removed.contains) }
    }
    let removeDelivered: @convention(block) @Sendable (AnyObject, [String]) -> Void = { _, removed in
      self.identifiers.withLock { $0.delivered.removeAll(where: removed.contains) }
    }
    let replacements: [(Selector, Any)] = [
      (#selector(UNUserNotificationCenter.getPendingNotificationRequests(completionHandler:)), getScheduled),
      (#selector(UNUserNotificationCenter.getDeliveredNotifications(completionHandler:)), getDelivered),
      (#selector(UNUserNotificationCenter.removePendingNotificationRequests(withIdentifiers:)), removeScheduled),
      (#selector(UNUserNotificationCenter.removeDeliveredNotifications(withIdentifiers:)), removeDelivered),
    ]
    let methods = try replacements.map { selector, block in
      (try #require(class_getInstanceMethod(UNUserNotificationCenter.self, selector)), block)
    }
    let originals = methods.map { method, block in
      (method, method_setImplementation(method, imp_implementationWithBlock(block)))
    }
    defer {
      for (method, original) in originals {
        method_setImplementation(method, original)
      }
    }
    try await body()
  }

  private static func request(_ identifier: String) -> UNNotificationRequest {
    UNNotificationRequest(identifier: identifier, content: UNNotificationContent(), trigger: nil)
  }
}

/// A delivered notification. The system makes the real ones and offers no initializer, so this one comes from an empty
/// archive.
private final class DeliveredNotification: UNNotification {
  nonisolated(unsafe) private var delivered: UNNotificationRequest!

  override var request: UNNotificationRequest { delivered }

  static func make(_ request: UNNotificationRequest) -> UNNotification {
    let archiver = NSKeyedArchiver(requiringSecureCoding: false)
    archiver.finishEncoding()
    let unarchiver = try! NSKeyedUnarchiver(forReadingFrom: archiver.encodedData)
    unarchiver.requiresSecureCoding = false
    let notification = DeliveredNotification(coder: unarchiver)!
    notification.delivered = request
    return notification
  }
}
