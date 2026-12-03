import Testing
import UIKit

@testable import learnX

/// The tests run inside the app; installing again changes nothing.
@MainActor
@Suite struct QuitWithoutWaitingTests {
  init() {
    QuitWithoutWaiting.install()
  }

  @Test func skipsFirebaseAnalyticsBackgroundTask() {
    let task = UIApplication.shared.beginBackgroundTask(withName: "APMAnalyticsMeasurementBackgroundTask")
    #expect(task == .invalid)
  }

  @Test func startsOtherBackgroundTasks() {
    let task = UIApplication.shared.beginBackgroundTask(withName: "GDTStorage")
    #expect(task != .invalid)
    UIApplication.shared.endBackgroundTask(task)
  }
}
