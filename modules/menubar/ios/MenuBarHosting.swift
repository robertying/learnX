import CoreGraphics
import Foundation

/// What the Mac's menu bar plugin does for the app: AppKit's status item, Dock icon and launch event, which Mac
/// Catalyst has no API for. The plugin (`ios/MacMenuBar`, an AppKit bundle the Mac app loads from its PlugIns)
/// compiles this file too; the Objective-C name makes both copies the same protocol at run time.
@MainActor
@objc(LXMenuBarHosting)
protocol MenuBarHosting: NSObjectProtocol {
  /// Whether macOS opened the app as a login item. Only known while AppKit posts that the app finished launching
  /// (`MenuBar.didFinishLaunching`), which handles the launch event.
  var launchedAsLoginItem: Bool { get }

  /// Whether learnX is the frontmost app, which UIKit doesn't say on the Mac.
  var isActive: Bool { get }

  /// Shows learnX's item in the menu bar, with a menu of Open, Check for New Content and Quit, titled in the app's
  /// language. Showing it again changes the titles.
  func showStatusItem(
    openTitle: String,
    checkTitle: String,
    quitTitle: String,
    onOpen: @escaping () -> Void,
    onCheck: @escaping () -> Void
  )

  /// Shows learnX in the Dock and the app switcher, with its menus, or leaves it only in the menu bar.
  func setShowsInDock(_ shows: Bool)

  /// Brings learnX to the front with all its windows, as clicking it in the Dock does, bringing back a minimized one
  /// when none is showing.
  func activate()
}

/// The menu bar item's icon: the X of the app icon (`ios/learnX/AppIcon.icon/Assets/1-text.svg`), one outline of
/// straight lines, drawn as a template image so macOS tints it like the other menu bar icons.
enum MenuBarIcon {
  /// The outline in the SVG's coordinates, origin at the top left.
  static let outline: [CGPoint] = [
    (0.6875, 632), (234.75, 287.25), (215.938, 348.062), (215.938, 313.062), (3.3125, 0.6875), (98.25, 0.6875),
    (267.125, 254.875), (303, 254.875), (250.938, 282.875), (440.375, 0.6875), (530.062, 0.6875), (311.75, 317),
    (311.75, 352), (292.938, 291.188), (525.25, 632), (430.75, 632), (262.75, 380), (226.875, 380),
    (278.938, 352.438), (89.9375, 632),
  ].map { CGPoint(x: $0.0, y: $0.1) }

  /// The SVG's size.
  static let artSize = CGSize(width: 531, height: 632)

  /// The icon's size in points. The X fills its whole height with thick strokes, so it's drawn as tall as the
  /// tallest system glyphs in the menu bar (Control Center, Spotlight), not at the 16-point size meant for round or
  /// boxed icons, where it would stand out as bigger and heavier than the rest.
  static let size = CGSize(width: (height * artSize.width / artSize.height).rounded(.up), height: height)

  private static let height: CGFloat = 14

  /// The outline fit into `size`, centered, origin at the top left.
  static func outline(fitting size: CGSize) -> [CGPoint] {
    let scale = min(size.width / artSize.width, size.height / artSize.height)
    let dx = (size.width - artSize.width * scale) / 2
    let dy = (size.height - artSize.height * scale) / 2
    return outline.map { CGPoint(x: dx + $0.x * scale, y: dy + $0.y * scale) }
  }
}
