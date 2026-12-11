import UIKit
import UIKit.UIGestureRecognizerSubclass

/// The app's windows on iPad and Mac. Each window is a scene with its own React root on the one JS runtime, and its
/// id is its scene session's persistent identifier, which the scene delegate hands JS as the root's `windowId`.
///
/// Links, menu commands, notification taps and toasts reach JS through emitters every root listens to, so JS asks
/// which window they're for (`targetWindowId`): the window the person last touched, clicked or brought to the front,
/// which takes the menu bar's commands and the keyboard, or the one a link, activity or quick action was just
/// delivered to.
public enum WindowTracker {
  /// The activity that `open(_:)` starts a window with.
  public static let openActivityType = "io.robertying.learnx.openWindow"
  static let urlKey = "url"

  private static let state = WindowState()

  /// The window that window-wide events are for, if one is known yet.
  public static var targetWindowId: String? { state.target }

  /// Whether the app can show more than one window: iPad and Mac, not iPhone. Set by `start(_:)`.
  public static var supportsMultipleWindows: Bool { state.supportsMultipleWindows }

  public static func setTarget(_ windowId: String) {
    state.target = windowId
  }

  @MainActor public static func setTarget(_ scene: UIScene) {
    setTarget(scene.session.persistentIdentifier)
  }

  /// Call once from the app delegate as the app launches: from then on, the key window is the target.
  @MainActor public static func start(_ application: UIApplication) {
    state.supportsMultipleWindows = application.supportsMultipleScenes
    KeyWindowObserver.shared.start()
  }

  /// Makes `window` the target whenever the person touches or clicks in it. On iPad each window on screen stays the
  /// key window of its own scene, so moving to another window posts no `didBecomeKeyNotification`.
  @MainActor public static func track(_ window: UIWindow) {
    if window.gestureRecognizers?.contains(where: { $0 is TouchTargetRecognizer }) != true {
      window.addGestureRecognizer(TouchTargetRecognizer())
    }
  }

  // MARK: Presenting

  /// The scene of the target window, while it's on screen.
  @MainActor public static func targetScene(application: UIApplication = .shared) -> UIWindowScene? {
    guard let id = targetWindowId else {
      return nil
    }
    return application.connectedScenes.lazy
      .compactMap { $0 as? UIWindowScene }
      .first { $0.session.persistentIdentifier == id && isOnScreen($0.activationState) }
  }

  static func isOnScreen(_ state: UIScene.ActivationState) -> Bool {
    state == .foregroundActive || state == .foregroundInactive
  }

  /// Whether `windowId` is one of the app's windows, among those of the scenes it has connected. On the Mac a sheet
  /// is a window of its own, in a scene the app never connects; the window it shows over stays the target.
  static func isAppWindow(_ windowId: String, among connectedIds: some Sequence<String>) -> Bool {
    connectedIds.contains(windowId)
  }

  /// What the target window shows on top, to present from what JS opens without saying which window it's for: a
  /// share sheet, an alert, a picker. React Native and Expo take the first scene in the foreground, which on iPad is
  /// any of the windows side by side.
  @MainActor public static func presenter(application: UIApplication = .shared) -> UIViewController? {
    targetScene(application: application).flatMap { topViewController(in: mainWindow(of: $0)) }
  }

  /// The window the scene delegate made, which React draws in. The key window may be an alert's own.
  @MainActor static func mainWindow(of scene: UIWindowScene) -> UIWindow? {
    (scene.delegate as? UIWindowSceneDelegate)?.window.flatMap { $0 } ?? scene.keyWindow
  }

  /// The controller presented last in `window`, leaving out one on its way out, as React Native picks.
  @MainActor static func topViewController(in window: UIWindow?) -> UIViewController? {
    var top = window?.rootViewController
    while let presented = top?.presentedViewController, !presented.isBeingDismissed {
      top = presented
    }
    return top
  }

  // MARK: Restoring windows

  /// Remembers the learnx:// link of what a window shows, which reopens it when the window comes back after a
  /// relaunch (`restorationActivity(for:)`). Nil forgets it.
  public static func setLink(_ link: String?, for windowId: String) {
    state.setLink(link, for: windowId)
  }

  static func link(for windowId: String) -> String? {
    state.link(for: windowId)
  }

  /// Forgets windows the person closed for good.
  public static func forget(_ windowIds: some Sequence<String>) {
    for id in windowIds {
      state.setLink(nil, for: id)
    }
  }

  /// What a window's scene saves to come back to the same place, or nil when it has nothing to restore.
  public static func restorationActivity(for windowId: String) -> NSUserActivity? {
    link(for: windowId).flatMap(URL.init(string:)).map(activity(opening:))
  }

  // MARK: Links before JS listens

  /// Notes a link delivered to a window after it connected. React Native passes such a link to JS as an event, which
  /// a window whose React root doesn't listen yet would miss: a link that brings the Mac app to the front with no
  /// window open reaches the window that opens for it a moment after it connects. Kept until the root takes it
  /// (`takeEarlyLink(for:)`); once it has, the root hears links as events.
  public static func noteLink(_ url: URL, for windowId: String) {
    state.noteLink(url.absoluteString, for: windowId)
  }

  /// The link a window got before its root listened, once. Call as the root starts listening for links.
  public static func takeEarlyLink(for windowId: String) -> String? {
    state.takeEarlyLink(for: windowId)
  }

  /// A window that disconnects connects again with a new root, which starts over.
  public static func windowDidDisconnect(_ windowId: String) {
    state.stopListening(windowId)
  }

  // MARK: Naming windows

  /// Names a window after what it shows: the Mac lists it by this name in the Dock's and the Window menu, and iPadOS
  /// in App Exposé, where every window would otherwise be called learnX.
  @MainActor public static func setTitle(
    _ title: String,
    for windowId: String,
    application: UIApplication = .shared
  ) {
    let scene = application.connectedScenes.first { $0.session.persistentIdentifier == windowId }
    scene?.title = title
  }

  // MARK: Opening windows

  static func activity(opening url: URL) -> NSUserActivity {
    let activity = NSUserActivity(activityType: openActivityType)
    activity.userInfo = [urlKey: url.absoluteString]
    return activity
  }

  /// The learnx:// link an activity from `activity(opening:)` opens.
  static func url(of activity: NSUserActivity) -> URL? {
    guard activity.activityType == openActivityType, let link = activity.userInfo?[urlKey] as? String else {
      return nil
    }
    return URL(string: link)
  }

  /// What a connecting window opens with: a link it was opened with, else a window opened by `open(_:)`, else what
  /// it showed before a relaunch (`restoration`, its session's restoration activity). `restored` says it is the last:
  /// nobody asked for the page, the window only comes back to it.
  public static func initialLink(
    urls: [URL],
    activities: [NSUserActivity],
    restoration: NSUserActivity?
  ) -> (url: URL, restored: Bool)? {
    if let url = urls.first ?? activities.lazy.compactMap(url(of:)).first {
      return (url, false)
    }
    return restoration.flatMap(url(of:)).map { ($0, true) }
  }

  /// What the window `windowId` opens with as it connects (`initialLink`), which it also shows from now on as far as
  /// its restoration goes. UIKit can save the window's restoration activity before JS has said what the window shows:
  /// a window connected in the background, or one UIKit takes back and connects again while the app runs. Saving
  /// none then would lose what the window comes back to the next time.
  public static func connect(
    _ windowId: String,
    urls: [URL],
    activities: [NSUserActivity],
    restoration: NSUserActivity?
  ) -> (url: URL, restored: Bool)? {
    let link = initialLink(urls: urls, activities: activities, restoration: restoration)
    if let link {
      setLink(link.url.absoluteString, for: windowId)
    }
    return link
  }

  /// Opens a new window on `url`, a learnx:// link.
  @MainActor public static func open(_ url: URL, application: UIApplication = .shared) {
    let options = UIScene.ActivationRequestOptions()
    // Where it opens from, so iPadOS animates it out of that window.
    options.requestingScene = application.connectedScenes.first {
      $0.session.persistentIdentifier == targetWindowId
    }
    let request = UISceneSessionActivationRequest(
      role: .windowApplication,
      userActivity: activity(opening: url),
      options: options
    )
    application.activateSceneSession(for: request, errorHandler: nil)
  }
}

/// What `WindowTracker` keeps. JS reads it on its own thread, UIKit sets it on the main one.
final class WindowState: @unchecked Sendable {
  private let lock = NSLock()
  private var _target: String?
  private var _supportsMultipleWindows = false
  private var links: [String: String] = [:]
  private var earlyLinks: [String: String] = [:]
  private var listening: Set<String> = []

  var target: String? {
    get { lock.withLock { _target } }
    set { lock.withLock { _target = newValue } }
  }

  var supportsMultipleWindows: Bool {
    get { lock.withLock { _supportsMultipleWindows } }
    set { lock.withLock { _supportsMultipleWindows = newValue } }
  }

  func link(for windowId: String) -> String? {
    lock.withLock { links[windowId] }
  }

  func setLink(_ link: String?, for windowId: String) {
    lock.withLock { links[windowId] = link }
  }

  func noteLink(_ link: String, for windowId: String) {
    lock.withLock {
      if !listening.contains(windowId) {
        earlyLinks[windowId] = link
      }
    }
  }

  func takeEarlyLink(for windowId: String) -> String? {
    lock.withLock {
      listening.insert(windowId)
      return earlyLinks.removeValue(forKey: windowId)
    }
  }

  func stopListening(_ windowId: String) {
    lock.withLock {
      listening.remove(windowId)
      earlyLinks[windowId] = nil
    }
  }
}

/// Makes the window that becomes key the target. On iPad, the window the person last touched is key; on the Mac,
/// the frontmost one, or a sheet over it, which leaves it the target.
@MainActor final class KeyWindowObserver: NSObject {
  static let shared = KeyWindowObserver()
  private var started = false

  func start() {
    guard !started else {
      return
    }
    started = true
    // A selector, unlike a block, doesn't hand the window to a @Sendable closure.
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(windowBecameKey(_:)),
      name: UIWindow.didBecomeKeyNotification,
      object: nil
    )
  }

  @objc func windowBecameKey(_ notification: Notification) {
    guard let scene = (notification.object as? UIWindow)?.windowScene else {
      return
    }
    let connectedIds = UIApplication.shared.connectedScenes.map(\.session.persistentIdentifier)
    if WindowTracker.isAppWindow(scene.session.persistentIdentifier, among: connectedIds) {
      WindowTracker.setTarget(scene)
    }
  }
}

/// Notes the window a touch starts in, then fails at once, so it never holds up or cancels the window's own gestures.
final class TouchTargetRecognizer: UIGestureRecognizer {
  init() {
    super.init(target: nil, action: nil)
    cancelsTouchesInView = false
    delaysTouchesEnded = false
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    // Added to the window itself (`track(_:)`).
    if let scene = (view as? UIWindow ?? view?.window)?.windowScene {
      WindowTracker.setTarget(scene)
    }
    state = .failed
  }
}
