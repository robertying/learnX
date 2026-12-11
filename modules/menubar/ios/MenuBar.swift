import UIKit

/// The app's windows as `MenuBar` sees them, behind a protocol so tests use a fake.
@MainActor
protocol AppWindows {
  /// The connected windows, by their scene session's identifier.
  var connectedWindows: Set<String> { get }
  /// Opens a new window, which connects later, or calls `failed` if the system refuses.
  func openWindow(failed: @escaping @MainActor () -> Void)
}

extension UIApplication: AppWindows {
  var connectedWindows: Set<String> {
    Set(connectedScenes.filter { $0 is UIWindowScene }.map(\.session.persistentIdentifier))
  }

  func openWindow(failed: @escaping @MainActor () -> Void) {
    requestSceneSessionActivation(nil, userActivity: nil, options: nil) { _ in
      Task { @MainActor in
        failed()
      }
    }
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

  /// The windows closed again as they connected (`windowWillConnect`). UIKit keeps one connected until it has
  /// destroyed its session, with nothing open in it.
  private static var refusedWindows: Set<String> = []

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
        if !windowRequested, opensHidden || !hasOpenWindow {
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
    opensHidden = !launchWindowConnected && (host.launchedAsLoginItem || defaults.bool(forKey: launchHiddenKey))
    if opensHidden {
      host.setShowsInDock(false)
      onHiddenLaunch()
    }
  }

  /// Whether `window` (its scene session's identifier), which is connecting, stays open. While learnX is hidden, only
  /// one `askedFor` (a link, a Spotlight result, Handoff) does, and learnX stops being hidden, as Open learnX would
  /// make it. Shows learnX in the Dock if so.
  public static func windowWillConnect(_ window: String, askedFor: Bool = false) -> Bool {
    launchWindowConnected = true
    if opensHidden {
      guard askedFor else {
        refusedWindows.insert(window)
        return false
      }
      opensHidden = false
    }
    windowRequested = false
    host?.setShowsInDock(true)
    return true
  }

  /// Leaves learnX only in the menu bar once its last window has closed.
  public static func windowDidDisconnect(_ window: String) {
    refusedWindows.remove(window)
    if openWindows.subtracting([window]).isEmpty {
      host?.setShowsInDock(false)
    }
  }

  /// The connected windows that stayed open.
  private static var openWindows: Set<String> {
    (windows?.connectedWindows ?? []).subtracting(refusedWindows)
  }

  private static var hasOpenWindow: Bool {
    !openWindows.isEmpty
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
    if !hasOpenWindow {
      windowRequested = true
      windows?.openWindow { windowRequested = false }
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
    refusedWindows = []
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
