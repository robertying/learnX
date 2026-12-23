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
}
