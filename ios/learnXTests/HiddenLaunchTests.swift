import Foundation
import Testing

@testable import learnX

/// expo-updates, started by hand.
@MainActor
private final class FakeUpdates: LaunchUpdates {
  var isActive: Bool
  private(set) var started: ((URL?) -> Void)?

  init(isActive: Bool) {
    self.isActive = isActive
  }

  func start(_ started: @escaping (URL?) -> Void) {
    self.started = started
  }
}

@MainActor
@Suite struct HiddenLaunchTests {
  private let update = URL(filePath: "/updates/app.bundle")

  @Test func startsTheHostWithReactNativesBundleWithoutUpdates() {
    var hosts: [URL?] = []
    var ran: [String] = []
    let launch = HiddenLaunch(updates: FakeUpdates(isActive: false)) { hosts.append($0) }
    launch.start()
    #expect(hosts == [nil])
    launch.whenHostStarted { ran.append("window") }
    #expect(ran == ["window"])
  }

  @Test func startsTheHostWithTheUpdateOnceExpoUpdatesHasStarted() throws {
    let updates = FakeUpdates(isActive: true)
    var hosts: [URL?] = []
    var ran: [String] = []
    let launch = HiddenLaunch(updates: updates) {
      hosts.append($0)
      ran.append("host")
    }
    launch.start()
    #expect(hosts.isEmpty)

    // A window asked for meanwhile waits for the host.
    launch.whenHostStarted { ran.append("window") }
    #expect(ran.isEmpty)

    try #require(updates.started)(update)
    #expect(hosts == [update])
    #expect(ran == ["host", "window"])

    // Later windows don't wait.
    launch.whenHostStarted { ran.append("another window") }
    #expect(ran == ["host", "window", "another window"])
  }

  @Test func startsTheHostWithReactNativesBundleWhenNoUpdateCanLaunch() throws {
    let updates = FakeUpdates(isActive: true)
    var hosts: [URL?] = []
    HiddenLaunch(updates: updates) { hosts.append($0) }.start()
    try #require(updates.started)(nil)
    #expect(hosts == [nil])
  }

  @Test func setsUpExpoUpdates() {
    // Debug builds load from Metro, with expo-updates off.
    #expect(!ExpoLaunchUpdates().isActive)
  }
}
