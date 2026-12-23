internal import LearnXWindows
import Testing
import UIKit

@testable import learnX

/// Drives the test host's own window scene, which launched through `SceneDelegate`.
@MainActor
@Suite(.serialized) struct SceneDelegateTests {
  let scene: UIWindowScene
  let delegate: SceneDelegate
  let windowId: String

  init() throws {
    scene = try #require(
      UIApplication.shared.connectedScenes.lazy.compactMap { $0 as? UIWindowScene }.first
    )
    delegate = try #require(scene.delegate as? SceneDelegate)
    windowId = scene.session.persistentIdentifier
  }

  /// Runs `body` with another window as the target, then puts the test host's window back as the target.
  private func withAnotherTarget(_ body: () -> Void) {
    WindowTracker.setTarget("another window")
    defer { WindowTracker.setTarget(windowId) }
    body()
  }

  @Test func aLinkOpenedInTheWindowMakesItTheTarget() {
    withAnotherTarget {
      delegate.scene(scene, openURLContexts: [])
      #expect(WindowTracker.targetWindowId == windowId)
    }
  }

  @Test func anActivityContinuedInTheWindowMakesItTheTarget() {
    withAnotherTarget {
      delegate.scene(scene, continue: NSUserActivity(activityType: "io.robertying.learnx.test"))
      #expect(WindowTracker.targetWindowId == windowId)
    }
  }

  @Test func aHomeScreenQuickActionMakesTheWindowTheTarget() {
    withAnotherTarget {
      let shortcut = UIApplicationShortcutItem(type: "io.robertying.learnx.test", localizedTitle: "Test")
      delegate.windowScene(scene, performActionFor: shortcut) { _ in }
      #expect(WindowTracker.targetWindowId == windowId)
    }
  }

  @Test func restoresTheLinkTheWindowShowed() throws {
    defer { WindowTracker.setLink(nil, for: windowId) }
    WindowTracker.setLink("learnx://notice/1", for: windowId)

    let activity = try #require(delegate.stateRestorationActivity(for: scene))
    #expect(activity.activityType == WindowTracker.openActivityType)
    let link = try #require(WindowTracker.initialLink(urls: [], activities: [], restoration: activity))
    #expect(link.url.absoluteString == "learnx://notice/1")
    #expect(link.restored)
  }

  @Test func restoresNothingForAWindowWithNoLink() {
    WindowTracker.setLink(nil, for: windowId)
    #expect(delegate.stateRestorationActivity(for: scene) == nil)
  }

  @Test func aWindowClosedForGoodHasNothingToRestore() throws {
    defer { WindowTracker.setLink(nil, for: windowId) }
    WindowTracker.setLink("learnx://notice/1", for: windowId)
    let appDelegate = try #require(UIApplication.shared.delegate as? AppDelegate)

    appDelegate.application(.shared, didDiscardSceneSessions: [scene.session])
    #expect(delegate.stateRestorationActivity(for: scene) == nil)
  }

  /// Kept there, the closed window's React root would go on running.
  @Test func theAppDelegateLetsGoOfAWindowThatCloses() throws {
    let appDelegate = try #require(UIApplication.shared.delegate as? AppDelegate)
    let previous = appDelegate.window
    defer { appDelegate.window = previous }
    let closing = SceneDelegate()
    closing.window = UIWindow(windowScene: scene)
    appDelegate.window = closing.window

    closing.sceneDidDisconnect(scene)
    #expect(appDelegate.window == nil)
  }

  @Test func theAppDelegateKeepsItsWindowWhenAnotherCloses() throws {
    let appDelegate = try #require(UIApplication.shared.delegate as? AppDelegate)
    let previous = appDelegate.window
    defer { appDelegate.window = previous }
    let open = UIWindow(windowScene: scene)
    appDelegate.window = open
    let closing = SceneDelegate()
    closing.window = UIWindow(windowScene: scene)

    closing.sceneDidDisconnect(scene)
    #expect(appDelegate.window === open)
  }

  /// Until the window's React root listens for links, the link is kept for it.
  @Test func aLinkOpenedInTheWindowWaitsForItsRoot() throws {
    WindowTracker.windowDidDisconnect(windowId)
    defer { WindowTracker.windowDidDisconnect(windowId) }

    delegate.scene(scene, openURLContexts: [LinkContext.opening("learnx://notice/1")])
    #expect(WindowTracker.takeEarlyLink(for: windowId) == "learnx://notice/1")
  }

  /// Connects a window as React Native is still starting for a launch without one, which leaves the window's root
  /// waiting, and returns its scene delegate.
  private func connectWaitingWindow(_ options: UIScene.ConnectionOptions) throws -> SceneDelegate {
    let appDelegate = try #require(UIApplication.shared.delegate as? AppDelegate)
    let previous = appDelegate.hiddenLaunch
    defer { appDelegate.hiddenLaunch = previous }
    let launch = HiddenLaunch(updates: FakeUpdates(isActive: true)) { _ in }
    launch.start()
    appDelegate.hiddenLaunch = launch

    let connecting = SceneDelegate()
    connecting.scene(scene, willConnectTo: scene.session, options: options)
    return connecting
  }

  @Test func aWindowWaitsForALaunchWithoutOneToStartReactNative() throws {
    defer { WindowTracker.setLink(nil, for: windowId) }
    let connecting = try connectWaitingWindow(WindowOptions.opening([]))
    #expect(connecting.window == nil)
  }

  @Test func aWindowsRootIsToldWhichWindowItIsAndItsLink() throws {
    defer { WindowTracker.setLink(nil, for: windowId) }
    let connecting = try connectWaitingWindow(WindowOptions.opening([LinkContext.opening("learnx://notice/1")]))
    let properties = try #require(connecting.initialProperties)
    #expect(properties["windowId"] as? String == windowId)
    #expect(properties["initialURL"] as? String == "learnx://notice/1")
    #expect(properties["initialURLRestored"] as? Bool == false)
  }
}

/// A link UIKit opens in a window. Only UIKit makes the contexts and options below, so they're made without their
/// unavailable initializers.
private final class LinkContext: UIOpenURLContext {
  private final class Options: UIScene.OpenURLOptions {
    override var sourceApplication: String? { nil }
    override var annotation: Any? { nil }
    override var openInPlace: Bool { false }
  }

  private var link: URL!
  override var url: URL { link }
  override var options: UIScene.OpenURLOptions { (Options.self as NSObject.Type).init() as! Options }

  static func opening(_ link: String) -> LinkContext {
    let context = (LinkContext.self as NSObject.Type).init() as! LinkContext
    context.link = URL(string: link)
    return context
  }
}

/// What a window connects with.
private final class WindowOptions: UIScene.ConnectionOptions {
  private var contexts: Set<UIOpenURLContext> = []
  override var urlContexts: Set<UIOpenURLContext> { contexts }
  override var userActivities: Set<NSUserActivity> { [] }

  static func opening(_ contexts: Set<UIOpenURLContext>) -> WindowOptions {
    let options = (WindowOptions.self as NSObject.Type).init() as! WindowOptions
    options.contexts = contexts
    return options
  }
}
