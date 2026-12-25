@testable import ExpoModulesCore
import Testing
import UIKit

@testable import LearnXWindows

/// The module as JS sees it; what its functions do is WindowTracker's (WindowTrackerTests).
@MainActor
@Suite(.serialized) struct WindowsModuleTests {
  @Test func definesItsFunctions() {
    let functions = WindowsModule(appContext: AppContext()).definition().functions
    #expect(
      Set(functions.keys) == [
        "supportsMultipleWindows", "targetWindowId", "setWindowLink", "takeEarlyLink", "setWindowTitle", "openWindow",
      ])
  }

  @Test func forwardsTheMacAppsActivationWhileJSListens() {
    let module = WindowsModule(appContext: AppContext())
    var sent: [Bool?] = []
    module.send = { name, body in sent.append(name == "onActiveChange" ? body["active"] as? Bool : nil) }
    module.startObserving()
    for name in AppActivation.notifications {
      NotificationCenter.default.post(name: name, object: nil)
    }
    module.stopObserving()
    // Nothing is listening any more.
    for name in AppActivation.notifications {
      NotificationCenter.default.post(name: name, object: nil)
    }
    #expect(sent == [true, false])
  }
}
