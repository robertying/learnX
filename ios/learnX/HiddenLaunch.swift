internal import EXUpdates
import Foundation

/// expo-updates as `HiddenLaunch` uses it, behind a protocol so tests use a fake.
@MainActor
protocol LaunchUpdates: AnyObject {
  /// Whether expo-updates picks the bundle to run: release builds with updates on. Otherwise React Native's own
  /// bundle runs.
  var isActive: Bool { get }

  /// Whether expo-updates has been started: by a window's root view, which then starts the host itself once
  /// expo-updates has found the update to launch.
  var isStarted: Bool { get }

  /// Finds the update to launch, the one downloaded last or the embedded one, and calls `started` on the main queue
  /// with its bundle, or nil if none can launch.
  func start(_ started: @escaping (URL?) -> Void)
}

/// Starts React Native without a window, for a launch as a login item on the Mac (`MenuBar.opensHidden`) or in the
/// background on iOS (`BackgroundLaunch`), the way a window's root view does it: through expo-updates when it's
/// active, so an update downloaded earlier runs, and with React Native's own bundle otherwise. A window that connects
/// while expo-updates is still starting waits for the host (`whenHostStarted`): its root view would otherwise wait
/// for an expo-updates start that never comes for it.
@MainActor
final class HiddenLaunch {
  private let updates: any LaunchUpdates
  /// Starts the host with the bundle at the URL, or React Native's own for nil.
  private let startHost: (URL?) -> Void
  /// What waits for the host, while expo-updates starts.
  private var waiting: [() -> Void]?

  init(updates: any LaunchUpdates, startHost: @escaping (URL?) -> Void) {
    self.updates = updates
    self.startHost = startHost
  }

  func start() {
    // A window that connected and was gone again before the launch looked for one has started expo-updates, and its
    // root view starts the host. expo-updates stops the app when started twice.
    guard !updates.isStarted else {
      return
    }
    guard updates.isActive else {
      startHost(nil)
      return
    }
    waiting = []
    updates.start { [self] bundleURL in
      startHost(bundleURL)
      let waiting = self.waiting ?? []
      self.waiting = nil
      waiting.forEach { $0() }
    }
  }

  /// Runs `body` once the host has started: at once, unless expo-updates is still starting.
  func whenHostStarted(_ body: @escaping () -> Void) {
    if waiting != nil {
      waiting?.append(body)
    } else {
      body()
    }
  }
}

/// expo-updates' controller. A window's root view sets it up and starts it (`ExpoUpdatesReactDelegateHandler`); with
/// no window, this does, and the root views of later windows find it started.
@MainActor
final class ExpoLaunchUpdates: NSObject, LaunchUpdates, AppControllerDelegate {
  private let controller: any AppControllerInterface
  /// Whether the controller has been started, by this or by a window's root view.
  private let controllerIsStarted: () -> Bool
  private var started: ((URL?) -> Void)?

  /// Sets up expo-updates' controller, which is also what React Native's host asks for its bundle
  /// (`ExpoUpdatesReactDelegateHandler.bundleURL`).
  override convenience init() {
    AppController.initializeWithoutStarting()
    let controller = AppController.sharedInstance
    self.init(controller: controller) { controller.isStarted }
  }

  init(controller: any AppControllerInterface, isStarted: @escaping () -> Bool) {
    self.controller = controller
    controllerIsStarted = isStarted
  }

  var isActive: Bool {
    controller.isActiveController
  }

  var isStarted: Bool {
    controllerIsStarted()
  }

  func start(_ started: @escaping (URL?) -> Void) {
    self.started = started
    // The controller keeps its delegate weakly; `HiddenLaunch` keeps this.
    controller.delegate = self
    controller.start()
  }

  // Called on the main queue.
  nonisolated func appController(_ appController: any AppControllerInterface, didStartWithSuccess success: Bool) {
    let bundleURL = appController.launchAssetUrl()
    MainActor.assumeIsolated {
      started?(bundleURL)
      started = nil
    }
  }
}
