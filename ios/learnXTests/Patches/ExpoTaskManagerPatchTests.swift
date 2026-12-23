import Foundation
import ObjectiveC
import Testing

internal import ExpoModulesCore
internal import ExpoTaskManager

/// What patches/expo-task-manager@58.0.17.patch changes on iOS: a background task that finishes on another thread
/// while the service still starts the tasks answers the system once, instead of the service reading the request as
/// it is released (crash). Each test repeats a race, which without the patch crashes the run or answers twice.
@Suite(.serialized) struct ExpoTaskManagerPatchTests {
  /// A number two threads count up and wait on by spinning, so both go on within a fraction of a microsecond.
  private final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var value = 0

    var count: Int { lock.withLock { value } }

    func add() {
      lock.withLock { value += 1 }
    }

    func wait(for count: Int) {
      while self.count < count {}
    }
  }

  /// Runs `body` as 0 and 1 on two threads. Not `concurrentPerform`, which may run one after the other.
  private func onTwoThreads(_ body: @escaping @Sendable (Int) -> Void) {
    let done = DispatchSemaphore(value: 0)
    for thread in 0...1 {
      Thread.detachNewThread {
        body(thread)
        done.signal()
      }
    }
    for _ in 0...1 { done.wait() }
  }

  private final class Service: EXTaskService, @unchecked Sendable {}

  /// Lets another thread finish its task, as JavaScript does, and returns to the service about when it does.
  ///
  /// An `EXTaskConsumerInterface`, which the test adds at run time: ExpoModulesCore also forward-declares the protocol,
  /// and depending on what the target's other files import, Swift finds only that and not the type.
  @objc(LearnXTestTaskConsumer) private final class Consumer: NSObject {
    nonisolated(unsafe) static var started = Counter()

    @objc var task: (any EXTaskInterface)?

    @objc func taskType() -> String { "test" }

    @objc func didRegisterTask(_ task: any EXTaskInterface) {}

    @objc static func supportsLaunchReason(_ launchReason: EXTaskLaunchReason) -> Bool {
      launchReason == EXTaskLaunchReasonBackgroundTask
    }

    @objc func didBecomeReadyToExecute(withData data: [AnyHashable: Any]?) {
      let started = Consumer.started
      started.add()
      // Finishing takes a few microseconds, so the return moves through them from one run to the next.
      let end = DispatchTime.now().uptimeNanoseconds + UInt64(started.count % 100) * 100
      while DispatchTime.now().uptimeNanoseconds < end {}
    }
  }

  @Test func answersOnceHoweverManyThreadsEvaluate() {
    let answers = (0..<100_000).map { _ in Counter() }
    nonisolated(unsafe) let requests = answers.map { answer in EXTaskExecutionRequest { _ in answer.add() } }
    let arrived = Counter()
    onTwoThreads { _ in
      for (index, request) in requests.enumerated() {
        arrived.add()
        arrived.wait(for: (index + 1) * 2)
        request.maybeEvaluate()
      }
    }
    #expect(answers.allSatisfy { $0.count == 1 })
  }

  @Test func answersATaskThatFinishesWhileTheServiceStartsIt() throws {
    class_addProtocol(Consumer.self, try #require(objc_getProtocol("EXTaskConsumerInterface")))
    // A subclass, since the service keeps its tasks in user defaults under its class name.
    let service = Service()
    let started = Counter()
    Consumer.started = started
    service.registerTask(
      withName: "sync", appId: "test", appUrl: "test://", consumerClass: Consumer.self, options: [:])
    defer {
      service.unregisterAllTasks(forAppId: "test")
      UserDefaults.standard.removeObject(forKey: NSStringFromClass(Service.self))
    }

    let runs = 100_000
    let answers = Counter()
    onTwoThreads { thread in
      for run in 1...runs {
        if thread == 0 {
          service.runTasks(with: EXTaskLaunchReasonBackgroundTask, userInfo: nil) { _ in answers.add() }
          answers.wait(for: run)
        } else {
          started.wait(for: run)
          service.notifyTask(
            withName: "sync", forAppId: "test", didFinishWithResponse: ["eventId": "1", "result": 1])
        }
      }
    }
    #expect(answers.count == runs)
  }
}
