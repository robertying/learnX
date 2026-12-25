import ExpoModulesCore
import ObjectiveC
import Testing
import UIKit

@testable import LearnXMenus

@MainActor
@Suite(.serialized) struct MenusModuleTests {
  @Test func forwardsCommandsWhileJSListens() {
    let module = MenusModule(appContext: AppContext())
    var sent: [String?] = []
    module.send = { name, body in sent.append(name == "onCommand" ? body["command"] as? String : name) }
    AppCommands.post("before")
    module.startObserving()
    AppCommands.post("refresh")
    // One without a command is ignored.
    NotificationCenter.default.post(name: AppCommands.notification, object: nil)
    module.stopObserving()
    AppCommands.post("after")
    #expect(sent == ["refresh"])
  }
}

func contextMenuAction(key: String, title: String, systemImage: String = "") -> ContextMenuAction {
  var action = ContextMenuAction()
  action.key = key
  action.title = title
  action.systemImage = systemImage
  return action
}

@MainActor
@Suite struct ContextMenuViewTests {
  @Test func offersAMenuOnlyWithActions() throws {
    let view = ContextMenuView(appContext: nil)
    let interaction = UIContextMenuInteraction(delegate: view)
    // UIKit adds helper interactions of its own beside a context menu's, so count only those.
    func menuInteractions() -> Int { view.interactions.filter { $0 is UIContextMenuInteraction }.count }
    #expect(menuInteractions() == 0)
    #expect(view.contextMenuInteraction(interaction, configurationForMenuAtLocation: .zero) == nil)

    view.setActions([contextMenuAction(key: "pin", title: "Pin", systemImage: "pin")])
    #expect(menuInteractions() == 1)
    #expect(view.contextMenuInteraction(interaction, configurationForMenuAtLocation: .zero) != nil)

    // Setting actions again keeps the one interaction.
    view.setActions([contextMenuAction(key: "hide", title: "Hide")])
    #expect(menuInteractions() == 1)

    view.setActions([])
    #expect(menuInteractions() == 0)
  }

  @Test func listsTheActions() throws {
    let view = ContextMenuView(appContext: nil)
    view.setActions([
      contextMenuAction(key: "pin", title: "Pin", systemImage: "pin"),
      contextMenuAction(key: "hide", title: "Hide"),
    ])

    let actions = view.menu().children.compactMap { $0 as? UIAction }

    #expect(actions.map(\.title) == ["Pin", "Hide"])
    #expect(actions[0].image != nil)
    #expect(actions[1].image == nil)
  }

  @Test func takesKeyboardFocusOnlyWhenFocusable() {
    // UIKit gives every view a plain UIFocusEffect of its own, drawn only on a view that takes focus, so a row
    // that can't is checked for the halo alone.
    let view = ContextMenuView(appContext: nil)
    #expect(!view.canBecomeFocused)
    #expect(!(view.focusEffect is UIFocusHaloEffect))

    view.keyboardFocusable = true
    #expect(view.canBecomeFocused)
    #expect(view.focusEffect is UIFocusHaloEffect)

    view.keyboardFocusable = false
    #expect(!view.canBecomeFocused)
    #expect(!(view.focusEffect is UIFocusHaloEffect))
  }

  @Test func opensOnReturnEnterOrSpace() {
    #expect(ContextMenuView.opens(.keyboardReturnOrEnter))
    #expect(ContextMenuView.opens(.keypadEnter))
    #expect(ContextMenuView.opens(.keyboardSpacebar))
    #expect(!ContextMenuView.opens(.keyboardDownArrow))
    #expect(!ContextMenuView.opens(.keyboardTab))
  }

  @Test func sendsTheChosenActionsKey() throws {
    let view = ContextMenuView(appContext: nil)
    var sent: [String?] = []
    view.onAction.onEventSent = { sent.append($0["key"] as? String) }
    view.setActions([contextMenuAction(key: "pin", title: "Pin"), contextMenuAction(key: "hide", title: "Hide")])

    let hide = try #require(view.menu().children.last as? UIAction)
    hide.performWithSender(nil, target: nil)
    #expect(sent == ["hide"])
  }

  @Test func theMenuShowsTheActionsSetWhenItOpens() throws {
    let view = ContextMenuView(appContext: nil)
    view.setActions([contextMenuAction(key: "pin", title: "Pin")])
    let interaction = UIContextMenuInteraction(delegate: view)
    let configuration = try #require(
      view.contextMenuInteraction(interaction, configurationForMenuAtLocation: .zero))
    view.setActions([contextMenuAction(key: "unpin", title: "Unpin")])

    // UIKit calls it as the menu opens.
    typealias ActionProvider = @convention(block) ([UIMenuElement]) -> UIMenu?
    let provider = try #require(configuration.value(forKey: "actionProvider")) as AnyObject
    let menu = unsafeBitCast(provider, to: ActionProvider.self)([])
    #expect(menu?.children.map(\.title) == ["Unpin"])
  }
}

/// A key press, which only UIKit makes otherwise.
private final class KeyPress: UIPress {
  private final class Key: UIKey {
    var code = UIKeyboardHIDUsage.keyboardTab
    override var keyCode: UIKeyboardHIDUsage { code }
  }

  private var pressedKey: Key?
  override var key: UIKey? { pressedKey }

  static func of(_ code: UIKeyboardHIDUsage) -> KeyPress {
    let press = KeyPress()
    let key = (Key.self as NSObject.Type).init() as! Key
    key.code = code
    press.pressedKey = key
    return press
  }
}

/// The view a row is in, which gets the presses the row lets through.
private final class PressRecorder: UIView {
  private(set) var phases: [String] = []

  override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) { phases.append("began") }
  override func pressesChanged(_ presses: Set<UIPress>, with event: UIPressesEvent?) { phases.append("changed") }
  override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) { phases.append("ended") }
  override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) { phases.append("cancelled") }
}

/// Presses keys on a row, focused or not as set: UIKit only moves focus with a keyboard connected.
@MainActor
@Suite struct ContextMenuViewKeyTests {
  private let row = ContextMenuView(appContext: nil)
  private let list = PressRecorder()

  init() {
    list.addSubview(row)
  }

  private func setFocused(_ focused: Bool) throws {
    let name = "FocusedContextMenuView"
    if NSClassFromString(name) == nil {
      let subclass: AnyClass = try #require(objc_allocateClassPair(ContextMenuView.self, name, 0))
      let isFocused: @convention(block) (AnyObject) -> Bool = { _ in true }
      let selector = #selector(getter: UIView.isFocused)
      let method = try #require(class_getInstanceMethod(ContextMenuView.self, selector))
      class_addMethod(subclass, selector, imp_implementationWithBlock(isFocused), method_getTypeEncoding(method))
      objc_registerClassPair(subclass)
    }
    object_setClass(row, focused ? try #require(NSClassFromString(name)) : ContextMenuView.self)
  }

  @Test(arguments: [UIKeyboardHIDUsage.keyboardReturnOrEnter, .keypadEnter, .keyboardSpacebar])
  func aFocusedRowOpensAndKeepsThePress(key: UIKeyboardHIDUsage) throws {
    var opened = 0
    row.onPrimaryAction.onEventSent = { _ in opened += 1 }
    try setFocused(true)

    let press = KeyPress.of(key)
    row.pressesBegan([press], with: nil)
    row.pressesChanged([press], with: nil)
    row.pressesEnded([press], with: nil)
    let cancelled = KeyPress.of(key)
    row.pressesBegan([cancelled], with: nil)
    row.pressesCancelled([cancelled], with: nil)
    #expect(opened == 2)
    #expect(list.phases.isEmpty)
  }

  @Test func otherKeysGoOnToTheList() throws {
    var opened = 0
    row.onPrimaryAction.onEventSent = { _ in opened += 1 }
    try setFocused(true)

    let press = KeyPress.of(.keyboardDownArrow)
    row.pressesBegan([press], with: nil)
    row.pressesChanged([press], with: nil)
    row.pressesEnded([press], with: nil)
    row.pressesCancelled([press], with: nil)
    #expect(opened == 0)
    #expect(list.phases == ["began", "changed", "ended", "cancelled"])
  }

  /// A press that began elsewhere, as one that a text field in the row has.
  @Test func aRowWithoutFocusLetsReturnThrough() throws {
    var opened = 0
    row.onPrimaryAction.onEventSent = { _ in opened += 1 }

    let press = KeyPress.of(.keyboardReturnOrEnter)
    row.pressesBegan([press], with: nil)
    row.pressesEnded([press], with: nil)
    #expect(opened == 0)
    #expect(list.phases == ["began", "ended"])
  }

  /// UIKit uses its press objects again.
  @Test(arguments: [true, false]) func aPressThatEndedIsForgotten(cancelled: Bool) throws {
    try setFocused(true)
    let press = KeyPress.of(.keyboardReturnOrEnter)
    row.pressesBegan([press], with: nil)
    if cancelled {
      row.pressesCancelled([press], with: nil)
    } else {
      row.pressesEnded([press], with: nil)
    }

    try setFocused(false)
    row.pressesBegan([press], with: nil)
    row.pressesChanged([press], with: nil)
    row.pressesEnded([press], with: nil)
    #expect(list.phases == ["began", "changed", "ended"])
  }
}
