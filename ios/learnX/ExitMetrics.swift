import FirebaseAnalytics
import MetricKit

/// How the app's runs ended and how much memory it used, as MetricKit reports them about once a day, sent to
/// Firebase Analytics. Crashlytics only sees crashes: when the system ends the app (for memory while it's suspended,
/// most often) nothing in the app runs, and MetricKit is where the system says so afterwards.
enum ExitMetrics {
  /// One event per reason the app's runs ended for, with how often.
  static let exitEvent = "app_exit"
  /// One event per report that has the memory numbers.
  static let memoryEvent = "app_memory"

  enum State: String {
    case foreground
    case background
  }

  /// A reason the app's runs ended for, and how often in the report's day.
  struct Exit: Equatable {
    let state: State
    let reason: String
    let count: Int
  }

  /// What one report says, in plain values: MetricKit's own types can't be made in tests.
  struct Report: Equatable {
    /// The version the numbers are about, which an update since may have replaced.
    var appVersion: String
    /// Exit counts by reason, zero for a reason that didn't happen.
    var foreground: [String: Int] = [:]
    var background: [String: Int] = [:]
    /// The most memory the app used, and its average while suspended, in bytes.
    var peakMemory: Double?
    var suspendedMemory: Double?
  }

  /// An event to log: its name and parameters.
  struct Event: Equatable {
    let name: String
    let parameters: [String: AnalyticsValue]
  }

  enum AnalyticsValue: Equatable {
    case string(String)
    case int(Int)

    var value: Any {
      switch self {
      case .string(let string): string
      case .int(let int): int
      }
    }
  }

  /// The reasons that happened, foreground first, each state's by name.
  static func exits(in report: Report) -> [Exit] {
    let happened = { (state: State, counts: [String: Int]) in
      counts
        .filter { $0.value > 0 }
        .sorted { $0.key < $1.key }
        .map { Exit(state: state, reason: $0.key, count: $0.value) }
    }
    return happened(.foreground, report.foreground) + happened(.background, report.background)
  }

  /// The events a report is sent as. Memory is in whole megabytes.
  static func events(for report: Report) -> [Event] {
    var events = exits(in: report).map { exit in
      Event(
        name: exitEvent,
        parameters: [
          "reason": .string(exit.reason),
          "state": .string(exit.state.rawValue),
          "count": .int(exit.count),
          "exit_app_version": .string(report.appVersion),
        ]
      )
    }
    var memory: [String: AnalyticsValue] = [:]
    if let peak = report.peakMemory {
      memory["peak_mb"] = .int(megabytes(peak))
    }
    if let suspended = report.suspendedMemory {
      memory["suspended_mb"] = .int(megabytes(suspended))
    }
    if !memory.isEmpty {
      memory["exit_app_version"] = .string(report.appVersion)
      events.append(Event(name: memoryEvent, parameters: memory))
    }
    return events
  }

  static func megabytes(_ bytes: Double) -> Int {
    Int((bytes / 1_048_576).rounded())
  }

  private static let subscriber = Subscriber()

  /// Asks MetricKit for its reports, after Firebase has started. Debug builds send nothing.
  static func start() {
    #if !DEBUG
    MXMetricManager.shared.add(subscriber)
    #endif
  }

  private final class Subscriber: NSObject, MXMetricManagerSubscriber, Sendable {
    func didReceive(_ payloads: [MXMetricPayload]) {
      for payload in payloads {
        for event in ExitMetrics.events(for: ExitMetrics.report(from: payload)) {
          Analytics.logEvent(event.name, parameters: event.parameters.mapValues(\.value))
        }
      }
    }
  }

  private static func report(from payload: MXMetricPayload) -> Report {
    var report = Report(appVersion: payload.latestApplicationVersion)
    if let exits = payload.applicationExitMetrics {
      let foreground = exits.foregroundExitData
      report.foreground = [
        "normal": foreground.cumulativeNormalAppExitCount,
        "memory_limit": foreground.cumulativeMemoryResourceLimitExitCount,
        "bad_access": foreground.cumulativeBadAccessExitCount,
        "abnormal": foreground.cumulativeAbnormalExitCount,
        "illegal_instruction": foreground.cumulativeIllegalInstructionExitCount,
        "watchdog": foreground.cumulativeAppWatchdogExitCount,
      ]
      let background = exits.backgroundExitData
      report.background = [
        "normal": background.cumulativeNormalAppExitCount,
        "memory_limit": background.cumulativeMemoryResourceLimitExitCount,
        "cpu_limit": background.cumulativeCPUResourceLimitExitCount,
        "memory_pressure": background.cumulativeMemoryPressureExitCount,
        "bad_access": background.cumulativeBadAccessExitCount,
        "abnormal": background.cumulativeAbnormalExitCount,
        "illegal_instruction": background.cumulativeIllegalInstructionExitCount,
        "watchdog": background.cumulativeAppWatchdogExitCount,
        "locked_file": background.cumulativeSuspendedWithLockedFileExitCount,
        "task_timeout": background.cumulativeBackgroundTaskAssertionTimeoutExitCount,
      ]
    }
    if let memory = payload.memoryMetrics {
      report.peakMemory = memory.peakMemoryUsage.converted(to: .bytes).value
      report.suspendedMemory = memory.averageSuspendedMemory.averageMeasurement.converted(to: .bytes).value
    }
    return report
  }
}
