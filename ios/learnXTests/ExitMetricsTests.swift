import Foundation
import MetricKit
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

  /// Each count is another number, so one read from the wrong place shows.
  @Test func readsMetricKitsReport() throws {
    let foreground = [
      "normal": "cumulativeNormalAppExitCount",
      "memory_limit": "cumulativeMemoryResourceLimitExitCount",
      "bad_access": "cumulativeBadAccessExitCount",
      "abnormal": "cumulativeAbnormalExitCount",
      "illegal_instruction": "cumulativeIllegalInstructionExitCount",
      "watchdog": "cumulativeAppWatchdogExitCount",
    ]
    let background = foreground.merging([
      "cpu_limit": "cumulativeCPUResourceLimitExitCount",
      "memory_pressure": "cumulativeMemoryPressureExitCount",
      "locked_file": "cumulativeSuspendedWithLockedFileExitCount",
      "task_timeout": "cumulativeBackgroundTaskAssertionTimeoutExitCount",
    ]) { $1 }
    func counts(_ names: [String: String], from first: Int) -> [String: Int] {
      Dictionary(uniqueKeysWithValues: names.keys.sorted().enumerated().map { ($1, first + $0) })
    }
    func exitData(_ type: NSObject.Type, _ names: [String: String], _ counts: [String: Int]) -> NSObject {
      let data = type.init()
      for (reason, name) in names { data.setValue(counts[reason], forKey: name) }
      return data
    }
    let foregroundCounts = counts(foreground, from: 1)
    let backgroundCounts = counts(background, from: 101)

    let exits = (MXAppExitMetric.self as NSObject.Type).init()
    exits.setValue(exitData(MXForegroundExitData.self, foreground, foregroundCounts), forKey: "foregroundExitData")
    exits.setValue(exitData(MXBackgroundExitData.self, background, backgroundCounts), forKey: "backgroundExitData")
    let suspended = (NSClassFromString("MXAverage") as! NSObject.Type).init()
    suspended.setValue(NSMeasurement(doubleValue: 90, unit: UnitInformationStorage.kilobytes), forKey: "averageMeasurement")
    let memory = (MXMemoryMetric.self as NSObject.Type).init()
    memory.setValue(NSMeasurement(doubleValue: 2, unit: UnitInformationStorage.megabytes), forKey: "peakMemoryUsage")
    memory.setValue(suspended, forKey: "averageSuspendedMemory")
    let payload = try #require((MXMetricPayload.self as NSObject.Type).init() as? MXMetricPayload)
    payload.setValue("19.2.0", forKey: "latestApplicationVersion")
    payload.setValue(exits, forKey: "applicationExitMetrics")
    payload.setValue(memory, forKey: "memoryMetrics")

    #expect(
      ExitMetrics.report(from: payload)
        == ExitMetrics.Report(
          appVersion: "19.2.0",
          foreground: foregroundCounts,
          background: backgroundCounts,
          peakMemory: 2_000_000,
          suspendedMemory: 90_000
        )
    )
  }
}
