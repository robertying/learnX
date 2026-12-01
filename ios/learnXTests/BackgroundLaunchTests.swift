import Testing
import UIKit

@testable import learnX

@Suite struct BackgroundLaunchTests {
  @Test func aBackgroundLaunchWithoutAWindowHasNone() {
    #expect(BackgroundLaunch.hasNoWindow(state: .background, connectedScenes: 0))
  }

  @Test func aLaunchWithAWindowHasOne() {
    // A window that isn't active yet leaves the app's state at background.
    #expect(!BackgroundLaunch.hasNoWindow(state: .background, connectedScenes: 1))
    #expect(!BackgroundLaunch.hasNoWindow(state: .inactive, connectedScenes: 1))
    #expect(!BackgroundLaunch.hasNoWindow(state: .active, connectedScenes: 1))
  }

  @Test func anAppInFrontIsNotABackgroundLaunch() {
    #expect(!BackgroundLaunch.hasNoWindow(state: .active, connectedScenes: 0))
    #expect(!BackgroundLaunch.hasNoWindow(state: .inactive, connectedScenes: 0))
  }

  @MainActor
  @Test func theTestHostLaunchedWithAWindow() {
    let application = UIApplication.shared
    #expect(
      !BackgroundLaunch.hasNoWindow(
        state: application.applicationState,
        connectedScenes: application.connectedScenes.count
      )
    )
  }
}
