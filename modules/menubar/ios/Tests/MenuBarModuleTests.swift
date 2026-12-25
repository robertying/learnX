@testable import ExpoModulesCore
import Foundation
import Testing

@testable import LearnXMenuBar

/// The module as JS sees it; what its functions do is MenuBar's and OpenAtLogin's (their tests).
@MainActor
@Suite(.serialized) struct MenuBarModuleTests {
  @Test func definesItsFunctions() {
    let functions = MenuBarModule(appContext: AppContext()).definition().functions
    #expect(
      Set(functions.keys) == ["showItem", "isActive", "waitForNetwork", "getOpenAtLogin", "setOpenAtLogin"])
  }

  @Test func showsTheItemWithTheLabelsFromJS() {
    // Off the Mac there's no plugin to show the item, so this only reads the labels.
    MenuBar.reset()
    let labels = MenuBarLabels()
    labels.open = "Open learnX"
    labels.checkForNewContent = "Check for New Content"
    labels.quit = "Quit learnX"
    MenuBarModule.showItem(labels)
  }

  @Test(.timeLimit(.minutes(1))) func waitsNoLongerThanUntilThereIsANetwork() async {
    // The tests' machine has one.
    await MenuBarModule.waitForNetwork()
  }

  #if !targetEnvironment(macCatalyst)
    @Test func saysNothingOfTheFrontmostAppOffTheMac() {
      MenuBar.reset()
      MenuBar.start {}
      #expect(MenuBarModule.isActive() == nil)
    }

    @Test func neverOpensAtLoginOffTheMac() throws {
      #expect(MenuBarModule.getOpenAtLogin() == "off")
      #expect(try MenuBarModule.setOpenAtLogin(true) == "off")
      #expect(try MenuBarModule.setOpenAtLogin(false) == "off")
    }
  #endif

  @Test func forwardsCheckForNewContentWhileJSListens() {
    let module = MenuBarModule(appContext: AppContext())
    var sent: [String] = []
    module.send = { name, _ in sent.append(name) }
    module.startObserving()
    NotificationCenter.default.post(name: MenuBar.checkForNewContent, object: nil)
    module.stopObserving()
    NotificationCenter.default.post(name: MenuBar.checkForNewContent, object: nil)
    #expect(sent == ["onCheckForNewContent"])
  }
}
