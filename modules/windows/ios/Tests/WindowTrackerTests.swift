import Testing
import UIKit

@testable import LearnXWindows

@Suite(.serialized) struct WindowTrackerTests {
  private let link = URL(string: "learnx://notice/abc")!

  @Test func opensWithTheLinkItsActivityCarries() throws {
    let activity = WindowTracker.activity(opening: link)
    #expect(activity.activityType == WindowTracker.openActivityType)
    #expect(WindowTracker.url(of: activity) == link)
  }

  @Test func ignoresOtherActivities() {
    let activity = NSUserActivity(activityType: "com.apple.corespotlightitem")
    activity.userInfo = ["url": "learnx://notice/abc"]
    #expect(WindowTracker.url(of: activity) == nil)
    #expect(WindowTracker.initialLink(urls: [], activities: [activity], restoration: activity) == nil)
  }

  @Test func takesALinkBeforeAnActivity() {
    let other = URL(string: "learnx://assignment")!
    let activity = WindowTracker.activity(opening: link)
    #expect(WindowTracker.initialLink(urls: [other], activities: [activity], restoration: nil)?.url == other)
    #expect(WindowTracker.initialLink(urls: [], activities: [activity], restoration: nil)?.url == link)
    #expect(WindowTracker.initialLink(urls: [], activities: [], restoration: nil) == nil)
  }

  @Test func saysWhenAWindowOnlyComesBackToWhatItShowed() throws {
    let other = URL(string: "learnx://assignment")!
    let restoration = WindowTracker.activity(opening: link)
    let restored = try #require(WindowTracker.initialLink(urls: [], activities: [], restoration: restoration))
    #expect(restored.url == link)
    #expect(restored.restored)

    // A link or a window opened on a page was asked for, whatever the window showed before.
    let opened = try #require(WindowTracker.initialLink(urls: [other], activities: [], restoration: restoration))
    #expect(opened.url == other)
    #expect(!opened.restored)
    let activity = WindowTracker.activity(opening: other)
    let window = try #require(WindowTracker.initialLink(urls: [], activities: [activity], restoration: restoration))
    #expect(window.url == other)
    #expect(!window.restored)
  }

  @Test func restoresTheLinkAWindowLastShowed() throws {
    #expect(WindowTracker.restorationActivity(for: "window-a") == nil)
    WindowTracker.setLink("learnx://file", for: "window-a")
    WindowTracker.setLink("learnx://notice/abc", for: "window-a")
    let activity = try #require(WindowTracker.restorationActivity(for: "window-a"))
    #expect(WindowTracker.url(of: activity) == link)

    WindowTracker.forget(["window-a"])
    #expect(WindowTracker.restorationActivity(for: "window-a") == nil)
  }

  @Test func aConnectingWindowKeepsWhatItComesBackToUntilJSSaysOtherwise() throws {
    defer { WindowTracker.forget(["window-c"]) }
    let restoration = WindowTracker.activity(opening: link)
    let connected = try #require(
      WindowTracker.connect("window-c", urls: [], activities: [], restoration: restoration)
    )
    #expect(connected.url == link)
    #expect(connected.restored)
    let saved = try #require(WindowTracker.restorationActivity(for: "window-c"))
    #expect(WindowTracker.url(of: saved) == link)

    // A window connecting with nothing to open has nothing to come back to yet.
    #expect(WindowTracker.connect("window-d", urls: [], activities: [], restoration: nil) == nil)
    #expect(WindowTracker.restorationActivity(for: "window-d") == nil)
  }

  @Test func keepsALinkDeliveredBeforeTheWindowListens() throws {
    defer { WindowTracker.windowDidDisconnect("window-early") }
    WindowTracker.noteLink(URL(string: "learnx://file")!, for: "window-early")
    WindowTracker.noteLink(link, for: "window-early")
    // Only the window it was delivered to takes it, once.
    #expect(WindowTracker.takeEarlyLink(for: "window-other") == nil)
    #expect(WindowTracker.takeEarlyLink(for: "window-early") == link.absoluteString)
    #expect(WindowTracker.takeEarlyLink(for: "window-early") == nil)
  }

  @Test func keepsNoLinkOnceTheWindowListens() {
    defer { WindowTracker.windowDidDisconnect("window-listening") }
    #expect(WindowTracker.takeEarlyLink(for: "window-listening") == nil)
    // JS hears this one as an event.
    WindowTracker.noteLink(link, for: "window-listening")
    #expect(WindowTracker.takeEarlyLink(for: "window-listening") == nil)

    // Connected again, its new root hasn't listened yet.
    WindowTracker.windowDidDisconnect("window-listening")
    WindowTracker.noteLink(link, for: "window-listening")
    #expect(WindowTracker.takeEarlyLink(for: "window-listening") == link.absoluteString)
  }

  @Test func aWindowThatDisconnectsDropsItsEarlyLink() {
    WindowTracker.noteLink(link, for: "window-gone")
    WindowTracker.windowDidDisconnect("window-gone")
    #expect(WindowTracker.takeEarlyLink(for: "window-gone") == nil)
    WindowTracker.windowDidDisconnect("window-gone")
  }

  @Test func setLinkNilForgetsTheWindow() {
    WindowTracker.setLink("learnx://today", for: "window-b")
    WindowTracker.setLink(nil, for: "window-b")
    #expect(WindowTracker.link(for: "window-b") == nil)
  }

  @Test func targetsTheLastWindowSet() {
    WindowTracker.setTarget("window-a")
    WindowTracker.setTarget("window-b")
    #expect(WindowTracker.targetWindowId == "window-b")
  }

  @MainActor @Test func namesTheWindowWithTheId() throws {
    let scene = try #require(UIApplication.shared.connectedScenes.first)
    let title = scene.title
    defer { scene.title = title }
    WindowTracker.setTitle("Homework 1", for: scene.session.persistentIdentifier)
    #expect(scene.title == "Homework 1")
    WindowTracker.setTitle("Notices", for: "another-window")
    #expect(scene.title == "Homework 1")
  }

  @MainActor @Test func targetsTheWindowThatBecomesKey() throws {
    let scene = try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
    WindowTracker.setTarget("another-window")
    KeyWindowObserver.shared.start()
    let window = UIWindow(windowScene: scene)
    NotificationCenter.default.post(name: UIWindow.didBecomeKeyNotification, object: window)
    #expect(WindowTracker.targetWindowId == scene.session.persistentIdentifier)
  }

  @Test func takesOnlyConnectedScenesAsWindows() {
    let connected = ["window-a", "window-b"]
    #expect(WindowTracker.isAppWindow("window-b", among: connected))
    // The scene Mac Catalyst shows a sheet in.
    #expect(!WindowTracker.isAppWindow("UINSSceneHostingViewController-1234", among: connected))
    #expect(!WindowTracker.isAppWindow("window-a", among: []))
  }

  @MainActor @Test func presentsInTheTargetWindowWhileItIsOnScreen() throws {
    let scene = try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
    WindowTracker.setTarget(scene)
    #expect(WindowTracker.targetScene() == (WindowTracker.isOnScreen(scene.activationState) ? scene : nil))

    WindowTracker.setTarget("another-window")
    #expect(WindowTracker.targetScene() == nil)
    #expect(WindowTracker.presenter() == nil)
  }

  @Test(arguments: [
    (UIScene.ActivationState.foregroundActive, true),
    (.foregroundInactive, true),
    (.background, false),
    (.unattached, false),
  ])
  func presentsOnlyInWindowsOnScreen(state: UIScene.ActivationState, onScreen: Bool) {
    #expect(WindowTracker.isOnScreen(state) == onScreen)
  }

  @MainActor @Test func presentsFromTheSceneDelegatesWindow() throws {
    let scene = try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
    let main = (scene.delegate as? UIWindowSceneDelegate)?.window.flatMap { $0 }
    #expect(WindowTracker.mainWindow(of: scene) == main ?? scene.keyWindow)
  }

  @MainActor @Test func presentsFromWhatTheWindowShowsOnTop() async throws {
    #expect(WindowTracker.topViewController(in: nil) == nil)

    let scene = try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
    let window = UIWindow(windowScene: scene)
    let root = UIViewController()
    window.rootViewController = root
    #expect(WindowTracker.topViewController(in: window) === root)

    window.makeKeyAndVisible()
    defer { window.isHidden = true }
    let sheet = UIViewController()
    // UIKit puts off a dismissal asked for while the presentation is still under way.
    await withCheckedContinuation { done in root.present(sheet, animated: false) { done.resume() } }
    #expect(WindowTracker.topViewController(in: window) === sheet)
    root.dismiss(animated: true)
    #expect(sheet.isBeingDismissed)
    #expect(WindowTracker.topViewController(in: window) === root)
  }

  @MainActor @Test func knowsWhetherTheAppCanShowSeveralWindows() {
    WindowTracker.start(.shared)
    #expect(WindowTracker.supportsMultipleWindows == UIApplication.shared.supportsMultipleScenes)
  }

  @MainActor @Test func targetsTheWindowATouchStartsIn() throws {
    let scene = try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
    let window = UIWindow(windowScene: scene)
    WindowTracker.track(window)
    WindowTracker.track(window)
    let recognizers = window.gestureRecognizers?.compactMap { $0 as? TouchTargetRecognizer } ?? []
    #expect(recognizers.count == 1)
    let recognizer = try #require(recognizers.first)
    #expect(!recognizer.cancelsTouchesInView)

    WindowTracker.setTarget("another-window")
    recognizer.touchesBegan([], with: UIEvent())
    #expect(WindowTracker.targetWindowId == scene.session.persistentIdentifier)
  }
}

