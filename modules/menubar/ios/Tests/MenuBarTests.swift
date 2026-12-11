import Foundation
import Testing
import UIKit

@testable import LearnXMenuBar

/// The plugin's side, recorded.
@MainActor
private final class FakeHost: NSObject, MenuBarHosting {
  var launchedAsLoginItem = false
  var isActive = false
  var showsInDock: [Bool] = []
  var activations = 0
  var titles: [String] = []
  var onOpen: (() -> Void)?
  var onCheck: (() -> Void)?
  /// Where coming to the front is posted, as AppKit does while activating an app that wasn't in front.
  var activationCenter: NotificationCenter?

  func showStatusItem(
    openTitle: String,
    checkTitle: String,
    quitTitle: String,
    onOpen: @escaping () -> Void,
    onCheck: @escaping () -> Void
  ) {
    titles = [openTitle, checkTitle, quitTitle]
    self.onOpen = onOpen
    self.onCheck = onCheck
  }

  func setShowsInDock(_ shows: Bool) {
    showsInDock.append(shows)
  }

  func activate() {
    activations += 1
    if !isActive {
      isActive = true
      activationCenter?.post(name: MenuBar.didBecomeActive, object: nil)
    }
  }
}

/// How many times something ran.
@MainActor
private final class Counter {
  var count = 0
}

/// Windows that open when asked, counted.
@MainActor
private final class FakeWindows: AppWindows {
  var connectedWindows: Set<String> = []
  var opened = 0
  /// Called when the system refuses the last window asked for.
  var failed: (@MainActor () -> Void)?

  func openWindow(failed: @escaping @MainActor () -> Void) {
    opened += 1
    self.failed = failed
  }
}

/// Each test starts the menu bar with a notification center of its own; serialized, as `MenuBar` is one per app.
@MainActor
@Suite(.serialized) struct MenuBarTests {
  private let center = NotificationCenter()
  private let host = FakeHost()
  private let windows = FakeWindows()
  private let hiddenLaunches = Counter()

  /// Starts the menu bar and, unless `finish` is false, finishes launching.
  private func start(loginItem: Bool = false, defaults: UserDefaults = .standard, finish: Bool = true) {
    MenuBar.reset(center: center)
    host.launchedAsLoginItem = loginItem
    let hiddenLaunches = hiddenLaunches
    MenuBar.start(host: host, windows: windows, center: center, defaults: defaults) { hiddenLaunches.count += 1 }
    if finish {
      finishLaunching()
    }
  }

  private func finishLaunching() {
    center.post(name: MenuBar.didFinishLaunching, object: nil)
  }

  private func comeToFront() {
    center.post(name: MenuBar.didBecomeActive, object: nil)
  }

  /// Connects a window as UIKit does, and says whether it stays open.
  private func connect(_ window: String = "window", askedFor: Bool = false) -> Bool {
    windows.connectedWindows.insert(window)
    return MenuBar.windowWillConnect(window, askedFor: askedFor)
  }

  /// Disconnects a window as UIKit does: when it closes, or once the session of one closed again is destroyed.
  private func disconnect(_ window: String = "window") {
    MenuBar.windowDidDisconnect(window)
    windows.connectedWindows.remove(window)
  }

  @Test func doesNothingWithoutThePlugin() {
    MenuBar.reset()
    MenuBar.start(host: nil, windows: windows, center: center)
    #expect(connect())
    disconnect()
    comeToFront()
    #expect(windows.opened == 0)
  }

  @Test func saysWhetherLearnXIsInFront() {
    MenuBar.reset()
    #expect(MenuBar.isActive == nil)
    start()
    #expect(MenuBar.isActive == false)
    host.isActive = true
    #expect(MenuBar.isActive == true)
  }

  @Test func showsLearnXInTheDockWhileAWindowIsOpen() {
    start()
    #expect(host.showsInDock.isEmpty)
    #expect(connect("first"))
    #expect(connect("second"))
    disconnect("first")
    #expect(host.showsInDock == [true, true])
    disconnect("second")
    #expect(host.showsInDock == [true, true, false])
  }

  @Test func opensNoWindowAsALoginItemUntilOneIsAskedFor() {
    start(loginItem: true)
    #expect(MenuBar.opensHidden)
    #expect(host.showsInDock == [false])
    #expect(hiddenLaunches.count == 1)
    // The windows it would restore.
    #expect(!connect("restored"))
    #expect(!connect("another"))

    MenuBar.open()
    #expect(!MenuBar.opensHidden)
    #expect(host.showsInDock == [false, true])
    #expect(host.activations == 1)
    #expect(windows.opened == 1)
    #expect(connect("opened"))
  }

  @Test func opensHiddenWithTheLaunchArgument() throws {
    let suite = "MenuBarTests.launchHidden"
    let defaults = try #require(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    start(defaults: defaults)
    #expect(!MenuBar.opensHidden)
    #expect(hiddenLaunches.count == 0)

    defaults.set(true, forKey: MenuBar.launchHiddenKey)
    start(defaults: defaults)
    #expect(MenuBar.opensHidden)
    #expect(host.showsInDock == [false])
    #expect(!connect())
  }

  @Test func opensAWindowAskedForAfterALoginLaunch() {
    start(loginItem: true)
    // A restored window, then one for a link or a Spotlight result.
    #expect(!connect("restored"))
    #expect(connect("asked", askedFor: true))
    #expect(!MenuBar.opensHidden)
    #expect(host.showsInDock == [false, true])
    // Coming to the front with it asks for no other.
    comeToFront()
    #expect(windows.opened == 0)
    // Windows that connect from then on stay.
    #expect(connect("later"))
  }

  @Test func asksForOneWindowWhenComingToTheFrontFromTheMenu() {
    start(loginItem: true)
    host.activationCenter = center
    MenuBar.showItem(openTitle: "", checkTitle: "", quitTitle: "")
    host.onOpen?()
    #expect(windows.opened == 1)
    #expect(host.activations == 1)
  }

  @Test func opensNoOtherWindowWhenLaunchingBringsLearnXToTheFront() {
    start()
    // Before UIKit connects the windows it opens at launch.
    comeToFront()
    #expect(windows.opened == 0)
    #expect(connect())
  }

  @Test func readsHowLearnXWasLaunchedOnceItFinishesLaunching() {
    start(loginItem: true, finish: false)
    #expect(!MenuBar.opensHidden)
    #expect(host.showsInDock.isEmpty)
    #expect(hiddenLaunches.count == 0)

    finishLaunching()
    #expect(MenuBar.opensHidden)
    #expect(host.showsInDock == [false])
    #expect(hiddenLaunches.count == 1)
    // Only once.
    finishLaunching()
    #expect(host.showsInDock == [false])
    #expect(hiddenLaunches.count == 1)
  }

  @Test func opensNoWindowWhenOpeningAsALoginItemBringsLearnXToTheFront() {
    // macOS opens a login item in front unless it's set to be hidden, before the app finishes launching.
    start(loginItem: true, finish: false)
    comeToFront()
    finishLaunching()
    #expect(windows.opened == 0)
    #expect(host.activations == 0)
    #expect(MenuBar.opensHidden)
    #expect(!connect())
  }

  @Test func opensNoWindowWhenLearnXComesToTheFrontJustAfterAHiddenLaunch() {
    // XCUITest brings the app to the front after it finishes launching, before the launch window connects.
    start(loginItem: true)
    comeToFront()
    #expect(windows.opened == 0)
    #expect(MenuBar.opensHidden)
    #expect(!connect())
    // Coming to the front after that is the user opening learnX.
    comeToFront()
    #expect(windows.opened == 1)
    #expect(!MenuBar.opensHidden)
  }

  @Test func staysOutOfTheWayOfAWindowThatConnectedBeforeLaunchFinished() {
    start(loginItem: true, finish: false)
    #expect(connect())
    finishLaunching()
    #expect(!MenuBar.opensHidden)
    #expect(hiddenLaunches.count == 0)
    #expect(host.showsInDock == [true])
  }

  @Test func opensAWindowWhenOpenedAgainAfterALoginLaunch() {
    start(loginItem: true)
    #expect(!connect())
    // Opened from Finder or the Dock.
    comeToFront()
    #expect(windows.opened == 1)
    #expect(!MenuBar.opensHidden)
    #expect(host.showsInDock == [false, true])
    #expect(connect("opened"))
  }

  @Test func opensAWindowWhenBroughtToTheFrontWithoutOne() {
    start()
    #expect(connect())
    disconnect()
    comeToFront()
    #expect(windows.opened == 1)
    // Coming to the front for that window asks for no other.
    comeToFront()
    #expect(windows.opened == 1)
    #expect(connect())

    // With a window open, it's up to UIKit.
    comeToFront()
    #expect(windows.opened == 1)
  }

  @Test func opensAWindowWhileTheOneClosedAtLaunchIsStillConnected() {
    start(loginItem: true)
    // UIKit keeps the window it restored connected until its session is destroyed.
    #expect(!connect("restored"))
    comeToFront()
    #expect(windows.opened == 1)
    #expect(connect("opened"))
    // Its session's end leaves the open window in the Dock.
    disconnect("restored")
    #expect(host.showsInDock == [false, true, true])
  }

  @Test func countsNoWindowClosedAtLaunchAsOpen() {
    start(loginItem: true)
    #expect(!connect("restored"))
    comeToFront()
    #expect(connect("opened"))
    // Closing the only open window leaves the Dock, and coming to the front opens one again.
    disconnect("opened")
    #expect(host.showsInDock == [false, true, true, false])
    comeToFront()
    #expect(windows.opened == 2)
  }

  @Test func asksAgainAfterTheSystemRefusesAWindow() {
    start()
    #expect(connect())
    disconnect()
    comeToFront()
    #expect(windows.opened == 1)
    windows.failed?()
    comeToFront()
    #expect(windows.opened == 2)
  }

  @Test func bringsTheOpenWindowsToTheFrontFromTheMenu() {
    start()
    MenuBar.showItem(openTitle: "Open learnX", checkTitle: "Check for New Content", quitTitle: "Quit learnX")
    #expect(host.titles == ["Open learnX", "Check for New Content", "Quit learnX"])
    #expect(connect())
    host.onOpen?()
    #expect(windows.opened == 0)
    #expect(host.activations == 1)
    // Not waiting for a new window: coming to the front with one open asks for nothing.
    comeToFront()
    #expect(windows.opened == 0)
  }

  @Test func postsCheckForNewContent() async {
    start()
    MenuBar.showItem(openTitle: "", checkTitle: "", quitTitle: "")
    await confirmation { checked in
      let observer = NotificationCenter.default.addObserver(
        forName: MenuBar.checkForNewContent,
        object: nil,
        queue: nil
      ) { _ in checked() }
      host.onCheck?()
      NotificationCenter.default.removeObserver(observer)
    }
  }

  #if !targetEnvironment(macCatalyst)
    @Test func loadsNoPluginOffTheMac() {
      MenuBar.reset()
      MenuBar.start {}
      #expect(!MenuBar.opensHidden)
      #expect(connect())
    }
  #endif

  @Test func seesTheAppsWindows() {
    // The test host's window.
    #expect(UIApplication.shared.connectedWindows.count == 1)
  }

  @Test func stopsListeningOnceReset() {
    start()
    MenuBar.reset(center: center)
    comeToFront()
    #expect(windows.opened == 0)
  }
}
