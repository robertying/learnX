import UIKit

/// Keeps a Mac window's frame across launches, as an `NSWindow` with a frame autosave name does in an AppKit app:
/// Mac Catalyst only brings the frame back with the window's saved state, which quitting discards unless "Close
/// windows when quitting an application" is turned off. Like AppKit's, the saved frame goes to one window (the first
/// to open); the system places the others (`cascaded(_:over:)`).
public enum WindowFrameAutosave {
  static let key = "Window Frame Main"
  /// How far the system cascades each new window from the one before it, right and down.
  static let cascadeStep: CGFloat = 29

  /// Windows that opened beside others and that the system hasn't placed yet.
  @MainActor private static var placing: Set<String> = []

  /// The frame last saved, if there's a usable one.
  static func savedFrame(in defaults: UserDefaults) -> CGRect? {
    guard let string = defaults.string(forKey: key) else {
      return nil
    }
    let frame = NSCoder.cgRect(for: string)
    return frame.width > 0 && frame.height > 0 ? frame : nil
  }

  /// Saves `frame`, unless it fills `screen` (full screen, which the next launch shouldn't open at) or is empty.
  static func save(_ frame: CGRect, screen: CGSize, in defaults: UserDefaults) {
    guard frame.width > 0, frame.height > 0, frame.size != screen else {
      return
    }
    defaults.set(NSCoder.string(for: frame), forKey: key)
  }

  /// Where a window the system placed at `frame` goes instead, or nil to leave it there. The system cascades a new
  /// window by its own record of where it put the others, which doesn't know of the saved frame the first one moved
  /// to, so a new window can open exactly over it, as if nothing opened. Such a window moves on down the cascade.
  static func cascaded(_ frame: CGRect, over others: [CGRect]) -> CGRect? {
    let covers = { (frame: CGRect) in others.contains { $0.origin == frame.origin } }
    guard !frame.isEmpty, covers(frame) else {
      return nil
    }
    var moved = frame
    while covers(moved) {
      moved = moved.offsetBy(dx: cascadeStep, dy: cascadeStep)
    }
    return moved
  }

  /// Opens the app's only window at the saved frame. Another window is left for the system to place
  /// (`frameChanged(_:)`).
  @MainActor public static func restore(_ scene: UIWindowScene, defaults: UserDefaults = .standard) {
    #if targetEnvironment(macCatalyst)
    let otherWindows = UIApplication.shared.connectedScenes.contains { $0 !== scene && $0 is UIWindowScene }
    if otherWindows {
      placing.insert(scene.session.persistentIdentifier)
      return
    }
    guard let frame = savedFrame(in: defaults) else {
      return
    }
    scene.requestGeometryUpdate(.Mac(systemFrame: frame))
    #endif
  }

  /// After the window moved or was resized: once the system has placed a window that opened beside others, moves it
  /// off any it covers (`cascaded(_:over:)`), and saves the window's frame.
  @MainActor public static func frameChanged(_ scene: UIWindowScene, defaults: UserDefaults = .standard) {
    #if targetEnvironment(macCatalyst)
    let frame = scene.effectiveGeometry.systemFrame
    if !frame.isEmpty, placing.remove(scene.session.persistentIdentifier) != nil {
      let others = UIApplication.shared.connectedScenes
        .compactMap { $0 as? UIWindowScene }
        .filter { $0 !== scene }
        .map(\.effectiveGeometry.systemFrame)
      if let moved = cascaded(frame, over: others) {
        // Saved once it gets there.
        scene.requestGeometryUpdate(.Mac(systemFrame: moved))
        return
      }
    }
    save(frame, screen: scene.screen.bounds.size, in: defaults)
    #endif
  }
}
