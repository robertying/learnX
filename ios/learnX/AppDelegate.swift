internal import Expo
internal import ExpoWidgets
internal import LearnXMenuBar
internal import LearnXMenus
internal import LearnXWindows
import ObjectiveC
import React
import ReactAppDependencyProvider

// Main-actor conformance: ExpoAppSceneDelegate reads the provider from scene(_:willConnectTo:), on the main actor.
@main
class AppDelegate: ExpoAppDelegate, @MainActor ExpoReactNativeFactoryProvider {
  var window: UIWindow?

  var reactNativeDelegate: ExpoReactNativeFactoryDelegate?
  var reactNativeFactory: RCTReactNativeFactory?
  var reactNativeFactoryModuleName: String { "learnX" }
  private var hiddenLaunch: HiddenLaunch?

  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication
      .LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    #if targetEnvironment(macCatalyst)
    QuitWithoutWaiting.install()
    #endif
    CrashReporting.start()
    ExitMetrics.start()
    TsinghuaHttps.install()
    UIScrollView.preferSoftTopEdgeEffect()
    UICollectionView.keepRefreshControlAboveRows()
    TextInputRecycling.disable()
    WindowTracker.start(application)
    TargetWindowPresenting.start()
    NotificationTapWindow.start()
    #if !targetEnvironment(macCatalyst)
    // Files are readable while a device with a passcode is unlocked, and for a few seconds after it locks.
    LiveActivitySuccession.start(isDeviceUnlocked: { UIApplication.shared.isProtectedDataAvailable })
    #endif

    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    let launched = super.application(
      application,
      didFinishLaunchingWithOptions: launchOptions
    )
    #if targetEnvironment(macCatalyst)
    ClosedWindows.shared.start()
    MenuBar.start { [weak self] in
      // Opened as a login item, with no window: JS starts without one, to sync and show the menu bar item.
      self?.startHostWithoutWindow(factory, launchOptions: launchOptions)
    }
    #else
    Task { @MainActor in
      try? await Task.sleep(for: BackgroundLaunch.wait)
      if BackgroundLaunch.hasNoWindow(
        state: application.applicationState,
        connectedScenes: application.connectedScenes.count
      ) {
        startHostWithoutWindow(factory, launchOptions: launchOptions)
      }
    }
    #endif
    return launched
  }

  /// Starts React Native's host with no window (`HiddenLaunch`). A window opened later joins this runtime.
  private func startHostWithoutWindow(
    _ factory: ExpoReactNativeFactory,
    launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) {
    let hiddenLaunch = HiddenLaunch(updates: ExpoLaunchUpdates()) { bundleURL in
      factory.rootViewFactory.initializeReactHost(
        launchOptions: launchOptions,
        bundleConfiguration: bundleURL.map { ExpoBundleConfiguration.configuration(bundleURL: $0) }
          ?? factory.bundleConfiguration,
        // Release builds have no dev menu, whose default configuration is then nil; React Native ignores it there.
        devMenuConfiguration: factory.devMenuConfiguration
          ?? RCTDevMenuConfiguration.default()
          ?? RCTDevMenuConfiguration()
      )
    }
    self.hiddenLaunch = hiddenLaunch
    hiddenLaunch.start()
  }

  /// Runs `body` once React Native's host has started, which a launch with no window does by itself
  /// (`HiddenLaunch`): at once after any other launch.
  func whenHostStarted(_ body: @escaping () -> Void) {
    if let hiddenLaunch {
      hiddenLaunch.whenHostStarted(body)
    } else {
      body()
    }
  }

  /// Windows closed for good (swiped away in App Exposé) have nothing left to restore.
  func application(_ application: UIApplication, didDiscardSceneSessions sceneSessions: Set<UISceneSession>) {
    WindowTracker.forget(sceneSessions.map(\.persistentIdentifier))
  }

  // Refresh, Search, Settings… and next/previous item in the menu bar, with their shortcuts.
  override func buildMenu(with builder: UIMenuBuilder) {
    super.buildMenu(with: builder)
    AppCommands.buildMenu(with: builder)
  }
}

class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {
  override func bundleURL() -> URL? {
    #if DEBUG
      return RCTBundleURLProvider.sharedSettings().jsBundleURL(
        forBundleRoot: "index"
      )
    #else
      return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
    #endif
  }
}

/// UIKit's AutoFill remembers the text fields it took as a username or password field, so a recycled credential
/// text input would carry that role into an unrelated one. React Native keeps a view out of its recycle pool when its
/// class answers `shouldBeRecycled` with NO, so text inputs get that. Call before React Native registers the class.
enum TextInputRecycling {
  static let className = "RCTTextInputComponentView"
  static let selector = NSSelectorFromString("shouldBeRecycled")

  static func disable() {
    _ = addClassMethod
  }

  private static let addClassMethod: Void = {
    guard let viewClass = NSClassFromString(className), let metaclass = object_getClass(viewClass) else {
      return
    }
    let shouldBeRecycled: @convention(block) (AnyClass) -> Bool = { _ in false }
    class_addMethod(metaclass, selector, imp_implementationWithBlock(shouldBeRecycled), "B@:")
  }()
}
