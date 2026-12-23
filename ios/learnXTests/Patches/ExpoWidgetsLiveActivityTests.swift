import ActivityKit
import Foundation
import Testing
import UIKit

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
    _ factory: LiveActivityFactory, props: String?, in seconds: TimeInterval
  ) throws -> LiveActivity {
    var schedule = LiveActivityScheduleRecord()
    schedule.startDate = Date(timeIntervalSinceNow: seconds)
    schedule.alertTitle = "Test"
    schedule.alertBody = "Test"
    schedule.alertSound = "silence.wav"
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
