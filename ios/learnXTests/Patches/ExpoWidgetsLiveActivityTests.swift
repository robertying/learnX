import ActivityKit
import Foundation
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
  @Test func aStartedActivityCancelsTheReminderThatBacksItUp() async throws {
    try await withFactory { factory in
      let center = UNUserNotificationCenter.current()
      // iOS holds no requests without the permission, and grants a provisional one without asking.
      try #require(try await center.requestAuthorization(options: [.alert, .provisional]))
      let prefix = "\(name):\(UUID().uuidString):"
      let ids = ["\(prefix)backup", "\(name):other"]
      defer { center.removePendingNotificationRequests(withIdentifiers: ids) }
      let content = UNMutableNotificationContent()
      content.title = "Test"
      do {
        for id in ids {
          try await center.add(
            UNNotificationRequest(
              identifier: id,
              content: content,
              trigger: UNTimeIntervalNotificationTrigger(timeInterval: 60 * 60, repeats: false)
            )
          )
        }
      } catch let error as NSError where error.domain == UNErrorDomain && error.code == 2003 {
        // Some simulators, CI's among them, grant the permission and still refuse every request ("Source is not
        // authorized"), so there is no reminder to cancel.
        try Test.cancel("iOS holds no notification requests here")
      }
      #expect(await pendingIdentifiers(of: center).isSuperset(of: ids))
      _ = try await started { try schedule(factory, props: nil, in: 2, clearsNotifications: [prefix]) }
      let deadline = ContinuousClock.now + .seconds(30)
      while await pendingIdentifiers(of: center).contains(ids[0]) {
        try #require(ContinuousClock.now < deadline, "Timed out waiting for the reminder to be cancelled")
        try await Task.sleep(for: .milliseconds(100))
      }
      #expect(await pendingIdentifiers(of: center).contains(ids[1]))
    }
  }

  // MARK: - Steps

  private func pendingIdentifiers(of center: UNUserNotificationCenter) async -> Set<String> {
    Set(await center.pendingNotificationRequests().map(\.identifier))
  }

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
