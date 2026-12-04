import AppKit

/// learnX's item in the Mac's menu bar, the Dock icon and the launch event, for `MenuBar` (modules/menubar), which
/// Mac Catalyst has no API for. This bundle's principal class; the Mac app loads it from its PlugIns.
@objc(LXMenuBarHost)
final class MenuBarHost: NSObject, MenuBarHosting {
  private var statusItem: NSStatusItem?
  private var onOpen: (() -> Void)?
  private var onCheck: (() -> Void)?

  var launchedAsLoginItem: Bool {
    // The open-application event that launched the app says whether it was opened as a login item.
    guard let event = NSAppleEventManager.shared().currentAppleEvent, event.eventID == kAEOpenApplication else {
      return false
    }
    return event.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
  }

  var isActive: Bool {
    NSApp.isActive
  }

  func showStatusItem(
    openTitle: String,
    checkTitle: String,
    quitTitle: String,
    onOpen: @escaping () -> Void,
    onCheck: @escaping () -> Void
  ) {
    self.onOpen = onOpen
    self.onCheck = onCheck
    let item = statusItem ?? NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    statusItem = item
    item.button?.image = Self.icon()
    item.button?.setAccessibilityLabel("learnX")

    let menu = NSMenu()
    menu.addItem(Self.item(openTitle, action: #selector(open), target: self))
    menu.addItem(Self.item(checkTitle, action: #selector(check), target: self))
    menu.addItem(.separator())
    menu.addItem(Self.item(quitTitle, action: #selector(quit), target: self))
    item.menu = menu
  }

  func setShowsInDock(_ shows: Bool) {
    NSApp.setActivationPolicy(shows ? .regular : .accessory)
  }

  func activate() {
    // Opened as the Dock or Finder opens it. An app asking to activate itself can lose to the app that was in front,
    // which takes the front back a moment later; one that Launch Services activates stays in front.
    let configuration = NSWorkspace.OpenConfiguration()
    configuration.activates = true
    NSWorkspace.shared.openApplication(at: Bundle.main.bundleURL, configuration: configuration) { _, _ in
      DispatchQueue.main.async {
        // Activating brings only the key and main windows forward; bring the rest, in their order, as the Dock does.
        NSApp.arrangeInFront(nil)
      }
    }
    // Like the Dock, bring back a minimized window when none is showing. Minimized windows can't become main, and
    // the menu bar's own windows never minimize.
    let windows = NSApp.windows
    if !windows.contains(where: { $0.isVisible && $0.canBecomeMain }),
      let minimized = windows.first(where: \.isMiniaturized)
    {
      minimized.deminiaturize(nil)
    }
  }

  @objc private func open() {
    onOpen?()
  }

  @objc private func check() {
    onCheck?()
  }

  /// Mac Catalyst hides the app before it quits and waits until AppKit says it has, which AppKit never does for an app
  /// with no window open: Catalyst gives up only after 5 s. Hidden first, the app quits at once.
  @objc private func quit() {
    NSApp.hide(nil)
    NSApp.terminate(nil)
  }

  private static func item(_ title: String, action: Selector, target: AnyObject) -> NSMenuItem {
    let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
    item.target = target
    return item
  }

  /// The X of the app icon as a template image, which macOS tints for the menu bar.
  private static func icon() -> NSImage {
    let image = NSImage(size: MenuBarIcon.size, flipped: true) { rect in
      let points = MenuBarIcon.outline(fitting: rect.size)
      guard let first = points.first else {
        return false
      }
      let path = NSBezierPath()
      path.move(to: first)
      points.dropFirst().forEach { path.line(to: $0) }
      path.close()
      NSColor.black.setFill()
      path.fill()
      return true
    }
    image.isTemplate = true
    return image
  }
}
