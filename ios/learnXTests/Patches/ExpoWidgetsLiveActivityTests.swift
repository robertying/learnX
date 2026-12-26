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
      let first = try schedule(factory, props: nil, in: 2)
      try await wait(for: "the first to start") { first.getState() == "active" }
      // Scheduled only now, since iOS may start both at once when the first is late.
      let second = try schedule(factory, props: nil, in: 2)
      try await wait(for: "the second to start") { second.getState() == "active" }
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
      let restored = try factory.schedule(props: nil, url: nil, staleDate: nil, schedule: record)
      try await wait(for: "it to start") { restored.getState() == "active" }

      // Its own start, not this one's, decides which one stays.
      let next = try schedule(factory, props: nil, in: 2)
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
      for id in ids {
        try await add(
          UNNotificationRequest(
            identifier: id,
            content: content,
            trigger: UNTimeIntervalNotificationTrigger(timeInterval: 60 * 60, repeats: false)
          ),
          to: center
        )
      }
      #expect(await pendingIdentifiers(of: center).isSuperset(of: ids))
      _ = try schedule(factory, props: nil, in: 2, clearsNotifications: [prefix])
      let deadline = ContinuousClock.now + .seconds(30)
      while await pendingIdentifiers(of: center).contains(ids[0]) {
        try #require(ContinuousClock.now < deadline, "Timed out waiting for the reminder to be cancelled")
        try await Task.sleep(for: .milliseconds(100))
      }
      #expect(await pendingIdentifiers(of: center).contains(ids[1]))
    }
  }

  // MARK: - Steps

  /// iOS can refuse a request just after it granted the permission ("Source is not authorized"), as it does on a slow
  /// machine's new simulator.
  private func add(_ request: UNNotificationRequest, to center: UNUserNotificationCenter) async throws {
    let deadline = ContinuousClock.now + .seconds(30)
    while true {
      do {
        return try await center.add(request)
      } catch {
        if ContinuousClock.now >= deadline { throw error }
        try await Task.sleep(for: .milliseconds(100))
      }
    }
  }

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
