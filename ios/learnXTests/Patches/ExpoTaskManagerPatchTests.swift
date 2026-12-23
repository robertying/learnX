import ExpoModulesCore
import Foundation
import Testing

internal import ExpoTaskManager

/// What patches/expo-task-manager@58.0.16.patch changes on iOS: a background task that finishes on another thread
/// while the service still starts the tasks answers the system once, instead of the service reading the request as
/// it is released (crash). Each test repeats a race, which without the patch crashes the run or answers twice.
@Suite(.serialized) struct ExpoTaskManagerPatchTests {
  private final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var value = 0

    var count: Int { lock.withLock { value } }

    func add() {
      lock.withLock { value += 1 }
    }
  }

  private final class Request: @unchecked Sendable {
    let request: EXTaskExecutionRequest

    init(_ request: EXTaskExecutionRequest) {
      self.request = request
    }
  }

  private final class Service: EXTaskService, @unchecked Sendable {}

  /// Finishes its task from another thread, as JavaScript does.
  @objc(LearnXTestTaskConsumer) private final class Consumer: NSObject, EXTaskConsumerInterface {
    nonisolated(unsafe) static var service: Service?

    var task: (any EXTaskInterface)?

    func taskType() -> String { "test" }

    func didRegisterTask(_ task: any EXTaskInterface) {}

    static func supportsLaunchReason(_ launchReason: EXTaskLaunchReason) -> Bool {
      launchReason == EXTaskLaunchReasonBackgroundTask
    }

    func didBecomeReadyToExecute(withData data: [AnyHashable: Any]?) {
      DispatchQueue.global(qos: .userInitiated).async {
        Consumer.service?.notifyTask(
          withName: "sync", forAppId: "test", didFinishWithResponse: ["eventId": "1", "result": 1])
      }
    }
  }

  @Test func answersOnceHoweverManyThreadsEvaluate() {
    for _ in 0..<5_000 {
      let answers = Counter()
      let request = Request(EXTaskExecutionRequest { _ in answers.add() })
      DispatchQueue.concurrentPerform(iterations: 4) { _ in request.request.maybeEvaluate() }
      #expect(answers.count == 1)
    }
  }

  @Test func answersATaskThatFinishesWhileTheServiceStartsIt() throws {
    // A subclass, since the service keeps its tasks in user defaults under its class name.
    let service = Service()
    Consumer.service = service
    service.registerTask(
      withName: "sync", appId: "test", appUrl: "test://", consumerClass: Consumer.self, options: [:])
    defer {
      service.unregisterAllTasks(forAppId: "test")
      UserDefaults.standard.removeObject(forKey: NSStringFromClass(Service.self))
      Consumer.service = nil
    }

    for _ in 0..<20_000 {
      let answered = DispatchSemaphore(value: 0)
      let answers = Counter()
      service.runTasks(with: EXTaskLaunchReasonBackgroundTask, userInfo: nil) { _ in
        answers.add()
        answered.signal()
      }
      try #require(answered.wait(timeout: .now() + 10) == .success)
      #expect(answers.count == 1)
    }
  }
}
