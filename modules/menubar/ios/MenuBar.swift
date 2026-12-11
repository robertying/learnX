import UIKit

/// The app's windows as `MenuBar` sees them, behind a protocol so tests use a fake.
@MainActor
protocol AppWindows {
  var hasOpenWindow: Bool { get }
  /// Opens a new window, which connects later.
  func openWindow()
}

extension UIApplication: AppWindows {
  var hasOpenWindow: Bool {
    connectedScenes.contains { $0 is UIWindowScene }
  }

  func openWindow() {
    requestSceneSessionActivation(nil, userActivity: nil, options: nil)
  }
}

/// The Mac app in the menu bar: its item there stays while learnX runs, so it keeps syncing and notifying with its
/// windows closed, and the Dock shows learnX only while it has a window open. Opened as a login item, it opens no
/// window. Does nothing on iPhone and iPad, where the plugin doesn't load.
@MainActor
public enum MenuBar {
  /// Posted when Check for New Content is chosen; `MenuBarModule` passes it on to JS.
  nonisolated static let checkForNewContent = Notification.Name("LXMenuBarCheckForNewContent")

  /// AppKit's notification that the app came to the front, which UIKit doesn't post on the Mac.
  nonisolated static let didBecomeActive = Notification.Name("NSApplicationDidBecomeActiveNotification")

  /// AppKit's notification that the app finished launching. Under Mac Catalyst it comes after UIKit's
  /// `application(_:didFinishLaunchingWithOptions:)` and just before the first window connects, and it is the only
  /// point where the launch event, which says whether macOS opened learnX as a login item, can be read.
  nonisolated static let didFinishLaunching = Notification.Name("NSApplicationDidFinishLaunchingNotification")

  private static var host: (any MenuBarHosting)?
  private static var windows: (any AppWindows)?
  private static var activationObserver: (any NSObjectProtocol)?
  private static var launchObserver: (any NSObjectProtocol)?
  private static var defaults = UserDefaults.standard
  private static var onHiddenLaunch: @MainActor () -> Void = {}

  /// Whether windows that connect now are closed again: learnX was opened as a login item and nobody has asked for
  /// a window since.
  public private(set) static var opensHidden = false

  /// The launch argument (`-launchHidden YES`) that opens learnX as a login item would, for tests: logging out and in
  /// is the only other way.
  static let launchHiddenKey = "launchHidden"

  /// Whether a new window was asked for and hasn't connected yet, so coming to the front for it doesn't ask again.
  private static var windowRequested = false

  /// Whether a window has connected since launch. Launching brings the app to the front before UIKit connects the
  /// windows it opens or restores, which then needs no other.
  private static var windowConnected = false

  /// Whether the app has finished launching, and read how.
  private static var launched = false

  /// Whether the first window UIKit connects at launch, which it opens or restores, has connected (kept or closed
  /// again). Launching brings learnX to the front before that, which isn't the user asking for a window: macOS
  /// activates a login item before it finishes launching, and XCUITest activates the app just after.
  private static var launchWindowConnected = false

  /// Loads the plugin and, once the app finishes launching, reads how learnX was launched. Call from
  /// `application(_:didFinishLaunchingWithOptions:)`. `onHiddenLaunch` runs when learnX opens with no window, before
  /// any window connects.
  public static func start(onHiddenLaunch: @escaping @MainActor () -> Void) {
    start(host: MenuBarPlugin.makeHost(), windows: UIApplication.shared, onHiddenLaunch: onHiddenLaunch)
  }

  static func start(
    host: (any MenuBarHosting)?,
    windows: any AppWindows,
    center: NotificationCenter = .default,
    defaults: UserDefaults = .standard,
    onHiddenLaunch: @escaping @MainActor () -> Void = {}
  ) {
    guard let host else {
      return
    }
    self.host = host
    self.windows = windows
    self.defaults = defaults
    self.onHiddenLaunch = onHiddenLaunch
    launchObserver = center.addObserver(forName: didFinishLaunching, object: nil, queue: nil) { _ in
      MainActor.assumeIsolated {
        finishLaunching()
      }
    }
    // Opening learnX from Finder, Spotlight or a notification brings it to the front, which asks for a window.
    activationObserver = center.addObserver(forName: didBecomeActive, object: nil, queue: nil) { _ in
      MainActor.assumeIsolated {
        guard launchWindowConnected else {
          return
        }
        if !windowRequested, opensHidden || (windowConnected && MenuBar.windows?.hasOpenWindow == false) {
          open()
        }
      }
    }
  }

  /// Reads how learnX was launched, once.
  private static func finishLaunching() {
    guard !launched, let host else {
      return
    }
    launched = true
    // A window that connected before this has already shown learnX as usual.
    opensHidden = !windowConnected && (host.launchedAsLoginItem || defaults.bool(forKey: launchHiddenKey))
    if opensHidden {
      host.setShowsInDock(false)
      onHiddenLaunch()
    }
  }

  /// Whether a window that's connecting stays open. While learnX is hidden, only one `askedFor` (a link, a Spotlight
  /// result, Handoff) does, and learnX stops being hidden, as Open learnX would make it. Shows learnX in the Dock if so.
  public static func windowWillConnect(askedFor: Bool = false) -> Bool {
    launchWindowConnected = true
    if opensHidden {
      guard askedFor else {
        return false
      }
      opensHidden = false
    }
    windowRequested = false
    windowConnected = true
    host?.setShowsInDock(true)
    return true
  }

  /// Leaves learnX only in the menu bar once its last window has closed.
  public static func windowDidDisconnect(remainingWindows: Int) {
    if remainingWindows == 0 {
      host?.setShowsInDock(false)
    }
  }

  /// Whether learnX is the frontmost app; nil without the plugin.
  static var isActive: Bool? {
    host?.isActive
  }

  /// Shows the menu bar item with its menu titled in the app's language.
  static func showItem(openTitle: String, checkTitle: String, quitTitle: String) {
    host?.showStatusItem(
      openTitle: openTitle,
      checkTitle: checkTitle,
      quitTitle: quitTitle,
      onOpen: { open() },
      onCheck: { NotificationCenter.default.post(name: checkForNewContent, object: nil) }
    )
  }

  /// Brings learnX to the front as clicking it in the Dock does: all its windows, or a new one without any.
  static func open() {
    opensHidden = false
    host?.setShowsInDock(true)
    // Asked for before coming to the front, which would ask for another.
    if windows?.hasOpenWindow == false {
      windows?.openWindow()
      windowRequested = true
    }
    host?.activate()
  }

  /// Forgets the host and the state, for tests.
  static func reset(center: NotificationCenter = .default) {
    for observer in [activationObserver, launchObserver].compactMap(\.self) {
      center.removeObserver(observer)
    }
    activationObserver = nil
    launchObserver = nil
    launched = false
    launchWindowConnected = false
    defaults = .standard
    onHiddenLaunch = {}
    host = nil
    windows = nil
    opensHidden = false
    windowRequested = false
    windowConnected = false
  }
}

/// Loads the Mac's menu bar plugin (`MacMenuBar.bundle` in the app's PlugIns, built from `ios/MacMenuBar`).
enum MenuBarPlugin {
  private static let hostClass: NSObject.Type? = {
    #if targetEnvironment(macCatalyst)
      guard let url = Bundle.main.builtInPlugInsURL?.appendingPathComponent("MacMenuBar.bundle"),
        let bundle = Bundle(url: url),
        bundle.load(),
        let hostClass = bundle.principalClass as? NSObject.Type,
        hostClass.conforms(to: MenuBarHosting.self)
      else {
        return nil
      }
      return hostClass
    #else
      return nil
    #endif
  }()

  @MainActor static func makeHost() -> (any MenuBarHosting)? {
    hostClass?.init() as? any MenuBarHosting
  }
}
