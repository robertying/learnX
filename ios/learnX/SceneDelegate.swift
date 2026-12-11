import UIKit
internal import Expo
internal import LearnXMenuBar
internal import LearnXWindows

/// One per window. On iPad and Mac the app can have several windows, each its own React root on the one JS runtime
/// (`src/hooks/useWindow.tsx`).
@objc(SceneDelegate)
class SceneDelegate: ExpoAppSceneDelegate {
  #if targetEnvironment(macCatalyst)
  // Wide enough for the list beside the narrowest detail pane (minDetailWidth in src/constants/SplitSizes.ts). Any
  // narrower, and UIKit shows the detail pane alone, with nothing to bring the list back.
  private static let minimumWindowWidth: CGFloat = 760
  #endif

  /// The root's props: which window it is, the learnx:// link it opens with, and whether that link is only what the
  /// window showed before a relaunch. React Native's `Linking.getInitialURL()` only knows the link that launched the
  /// app, not one a later window opened with.
  private var windowProperties: [AnyHashable: Any]?

  override var initialProperties: [AnyHashable: Any]? {
    windowProperties
  }

  override func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    #if targetEnvironment(macCatalyst)
    // A link, a Spotlight result or Handoff asks for this window; a window restored from the last run doesn't.
    let askedFor = !connectionOptions.urlContexts.isEmpty || !connectionOptions.userActivities.isEmpty
    guard MenuBar.windowWillConnect(session.persistentIdentifier, askedFor: askedFor) else {
      // Opened as a login item, with no window. Destroying the session drops what it would restore, so a window
      // opened later starts afresh.
      UIApplication.shared.requestSceneSessionDestruction(session, options: nil)
      return
    }
    #endif
    // Before React Native starts: what the connection delivers is for this window.
    WindowTracker.setTarget(scene)
    var properties: [AnyHashable: Any] = ["windowId": session.persistentIdentifier]
    let initialLink = WindowTracker.connect(
      session.persistentIdentifier,
      urls: connectionOptions.urlContexts.map(\.url),
      activities: Array(connectionOptions.userActivities),
      restoration: session.stateRestorationActivity
    )
    if let initialLink {
      properties["initialURL"] = initialLink.url.absoluteString
      properties["initialURLRestored"] = initialLink.restored
    }
    windowProperties = properties

    // A window asked for while a launch with no window is still starting React Native waits for it.
    let appDelegate = UIApplication.shared.delegate as? AppDelegate
    appDelegate?.whenHostStarted { [self] in
      startReactNative(scene, session: session, options: connectionOptions)
    }
    #if targetEnvironment(macCatalyst)
    if let windowScene = scene as? UIWindowScene {
      // Each screen draws its own title in its header. The window's title (`WindowTracker.setTitle`) is for the Dock
      // and the Window menu, so the title bar shouldn't draw it a second time.
      windowScene.titlebar?.titleVisibility = .hidden
      if let restrictions = windowScene.sizeRestrictions {
        restrictions.minimumSize.width = max(
          restrictions.minimumSize.width,
          Self.minimumWindowWidth
        )
      }
      WindowFrameAutosave.restore(windowScene)
    }
    #endif
  }

  /// Makes the window and starts its React root.
  private func startReactNative(
    _ scene: UIScene,
    session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    super.scene(scene, willConnectTo: session, options: connectionOptions)
    if let window {
      WindowTracker.track(window)
    }
  }

  #if targetEnvironment(macCatalyst)
  /// Called after the window moves or is resized, among other changes.
  func windowScene(
    _ windowScene: UIWindowScene,
    didUpdate previousCoordinateSpace: any UICoordinateSpace,
    interfaceOrientation previousInterfaceOrientation: UIInterfaceOrientation,
    traitCollection previousTraitCollection: UITraitCollection
  ) {
    WindowFrameAutosave.frameChanged(windowScene)
  }
  #endif

  override func sceneDidDisconnect(_ scene: UIScene) {
    // Expo mirrors the newest window onto the app delegate. Left there, a closed window would keep its React root
    // running, so hand over another window's.
    if let appDelegate = UIApplication.shared.delegate as? AppDelegate, let window, appDelegate.window === window {
      appDelegate.window = UIApplication.shared.connectedScenes
        .lazy
        .filter { $0 !== scene }
        .compactMap { ($0.delegate as? SceneDelegate)?.window }
        .first
    }
    super.sceneDidDisconnect(scene)
    WindowTracker.windowDidDisconnect(scene.session.persistentIdentifier)
    #if targetEnvironment(macCatalyst)
    MenuBar.windowDidDisconnect(scene.session.persistentIdentifier)
    // A window disconnects when it closes, and a closed one stays closed after a relaunch. Its session is no longer
    // among the app's open ones by now.
    if ClosedWindows.shared.destroysSession() {
      UIApplication.shared.requestSceneSessionDestruction(scene.session, options: nil)
    }
    #endif
  }

  // What these deliver is for this window, so it becomes the target before JS hears of it.

  override func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    WindowTracker.setTarget(scene)
    // React Native passes the link to JS as an event, which this window's root misses if it isn't listening yet.
    if let url = URLContexts.first?.url {
      WindowTracker.noteLink(url, for: scene.session.persistentIdentifier)
    }
    super.scene(scene, openURLContexts: URLContexts)
  }

  override func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    WindowTracker.setTarget(scene)
    super.scene(scene, continue: userActivity)
  }

  override func windowScene(
    _ windowScene: UIWindowScene,
    performActionFor shortcutItem: UIApplicationShortcutItem,
    completionHandler: @escaping (Bool) -> Void
  ) {
    WindowTracker.setTarget(windowScene)
    super.windowScene(windowScene, performActionFor: shortcutItem, completionHandler: completionHandler)
  }

  /// Reopens what the window showed when it comes back after a relaunch.
  @objc func stateRestorationActivity(for scene: UIScene) -> NSUserActivity? {
    WindowTracker.restorationActivity(for: scene.session.persistentIdentifier)
  }
}
