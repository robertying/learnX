import Testing

@testable import learnX

@Suite struct ExitMetricsTests {
  @Test func listsOnlyTheReasonsThatHappened() {
    let report = ExitMetrics.Report(
      appVersion: "19.2.0",
      foreground: ["normal": 0, "watchdog": 1],
      background: ["normal": 3, "memory_pressure": 2, "memory_limit": 0]
    )
    #expect(
      ExitMetrics.exits(in: report) == [
        ExitMetrics.Exit(state: .foreground, reason: "watchdog", count: 1),
        ExitMetrics.Exit(state: .background, reason: "memory_pressure", count: 2),
        ExitMetrics.Exit(state: .background, reason: "normal", count: 3),
      ]
    )
  }

  @Test func sendsAnEventPerReasonWithTheVersionItIsAbout() {
    let report = ExitMetrics.Report(appVersion: "19.2.0", background: ["memory_pressure": 2])
    #expect(
      ExitMetrics.events(for: report) == [
        ExitMetrics.Event(
          name: "app_exit",
          parameters: [
            "reason": .string("memory_pressure"),
            "state": .string("background"),
            "count": .int(2),
            "exit_app_version": .string("19.2.0"),
          ]
        )
      ]
    )
  }

  @Test func sendsMemoryInWholeMegabytes() {
    let report = ExitMetrics.Report(
      appVersion: "19.2.0",
      peakMemory: 150.4 * 1_048_576,
      suspendedMemory: 90.6 * 1_048_576
    )
    #expect(
      ExitMetrics.events(for: report) == [
        ExitMetrics.Event(
          name: "app_memory",
          parameters: [
            "peak_mb": .int(150),
            "suspended_mb": .int(91),
            "exit_app_version": .string("19.2.0"),
          ]
        )
      ]
    )
  }

  @Test func sendsNothingForAReportWithNeither() {
    #expect(ExitMetrics.events(for: ExitMetrics.Report(appVersion: "19.2.0", background: ["normal": 0])).isEmpty)
  }

  @Test func valuesGoToAnalyticsAsTheyAre() {
    #expect(ExitMetrics.AnalyticsValue.string("normal").value as? String == "normal")
    #expect(ExitMetrics.AnalyticsValue.int(3).value as? Int == 3)
  }
}
