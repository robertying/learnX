internal import ExpoModulesCore
internal import LearnXWindows
import ObjectiveC
import UIKit

/// React Native and Expo present what JS opens (a share sheet, an action sheet, an alert, a document or photo picker)
/// in the first scene in the foreground, as no call from JS says which window it's for. On iPad every window side by
/// side is in the foreground, so a share sheet could open in another window than the one it was asked for in. They
/// present in the target window instead (`WindowTracker`): the one the person last touched, clicked or brought to the
/// front. With no target on screen (a launch with no window), they keep their own choice.
///
/// React Native's native code is prebuilt, so its presenters are swapped at runtime: `RCTPresentedViewController()`
/// asks `RCTUtilsUIOverride` first, and `RCTAlertController` makes its alert window in `RCTKeyWindow()`'s scene
/// unless it has one. Expo asks `SceneGeometry` (`patches/README.md`). Call once, before React Native starts.
///
/// On the Mac an alert shows from the target window's sheet while it shows one (a page sheet such as the SSO page),
/// not from a window of its own: Mac Catalyst shows an alert-level window's alert as a sheet of the window, which
/// AppKit queues behind the sheet already there, so it would show only once that sheet closes.
enum TargetWindowPresenting {
  static let overrideClassName = "RCTUtilsUIOverride"
  static let alertClassName = "RCTAlertController"
  static let hasPresentedSelector = NSSelectorFromString("hasPresentedViewController")
  static let presentedSelector = NSSelectorFromString("presentedViewController")
  static let showSelector = NSSelectorFromString("show:completion:")
  static let alertWindowKey = "alertWindow"

  @MainActor static func start() {
    SceneGeometry.preferredScene = { WindowTracker.targetScene() }
    _ = swapPresenters
  }

  private static let swapPresenters: Void = {
    presentFromTargetWindow()
    showAlertsInTargetWindow()
  }()

  /// Runs `body` when on the main thread, where UIKit's presenters are asked for; nil elsewhere.
  private static func onMain<T: Sendable>(_ body: @MainActor () -> T?) -> T? {
    Thread.isMainThread ? MainActor.assumeIsolated(body) : nil
  }

  /// `RCTPresentedViewController()` returns the override's controller when it has one, and the key window's top
  /// controller otherwise. Here the override answers with the target window's, unless someone set one of their own.
  private static func presentFromTargetWindow() {
    guard let overrideClass = NSClassFromString(overrideClassName),
      let hasMethod = class_getClassMethod(overrideClass, hasPresentedSelector),
      let presentedMethod = class_getClassMethod(overrideClass, presentedSelector)
    else {
      return
    }
    typealias HasPresented = @convention(c) (AnyClass, Selector) -> Bool
    typealias Presented = @convention(c) (AnyClass, Selector) -> UIViewController?
    let hasOwn = unsafeBitCast(method_getImplementation(hasMethod), to: HasPresented.self)
    let own = unsafeBitCast(method_getImplementation(presentedMethod), to: Presented.self)

    let hasPresented: @convention(block) (AnyClass) -> Bool = { cls in
      hasOwn(cls, hasPresentedSelector) || onMain { WindowTracker.presenter() } != nil
    }
    let presented: @convention(block) (AnyClass) -> UIViewController? = { cls in
      own(cls, presentedSelector) ?? onMain { WindowTracker.presenter() }
    }
    method_setImplementation(hasMethod, imp_implementationWithBlock(hasPresented))
    method_setImplementation(presentedMethod, imp_implementationWithBlock(presented))
  }

  /// Gives an alert its window in the target window's scene before it shows, as React Native would make it there. On
  /// the Mac, an alert shows from the target window's sheet instead while it shows one.
  private static func showAlertsInTargetWindow() {
    guard let alertClass = NSClassFromString(alertClassName),
      let showMethod = class_getInstanceMethod(alertClass, showSelector)
    else {
      return
    }
    typealias Show = @convention(c) (AnyObject, Selector, Bool, (@convention(block) () -> Void)?) -> Void
    let show = unsafeBitCast(method_getImplementation(showMethod), to: Show.self)

    let showInTarget: @convention(block) (UIViewController, Bool, (@convention(block) () -> Void)?) -> Void = {
      alert, animated, completion in
      #if targetEnvironment(macCatalyst)
      // React Native shows alerts on the main thread.
      nonisolated(unsafe) let completion = completion
      if onMain({ showFromSheet(alert, animated: animated, completion: completion) }) == true {
        return
      }
      #endif
      onMain { prepareAlertWindow(for: alert) }
      show(alert, showSelector, animated, completion)
    }
    method_setImplementation(showMethod, imp_implementationWithBlock(showInTarget))
  }

  /// Presents `alert` from the target window's sheet, if it shows one; false when it shows none.
  @MainActor private static func showFromSheet(
    _ alert: UIViewController,
    animated: Bool,
    completion: (() -> Void)?
  ) -> Bool {
    guard let sheet = sheetPresenter(over: WindowTracker.presenter()) else {
      return false
    }
    sheet.present(alert, animated: animated, completion: completion)
    return true
  }

  /// `top`, what a window shows on top, when it's a presented controller (a sheet); nil when it's the window's root.
  @MainActor static func sheetPresenter(over top: UIViewController?) -> UIViewController? {
    top?.presentingViewController == nil ? nil : top
  }

  @MainActor static func prepareAlertWindow(for alert: UIViewController) {
    guard let scene = WindowTracker.targetScene(), !hasAlertWindow(alert) else {
      return
    }
    alert.setValue(alertWindow(in: scene), forKey: alertWindowKey)
  }

  /// Whether the alert made its window already, without the getter, which makes one.
  static func hasAlertWindow(_ alert: UIViewController) -> Bool {
    guard let ivar = class_getInstanceVariable(type(of: alert), "_\(alertWindowKey)") else {
      return false
    }
    return object_getIvar(alert, ivar) != nil
  }

  /// The window React Native makes for an alert, in `scene`.
  @MainActor static func alertWindow(in scene: UIWindowScene) -> UIWindow {
    let window = UIWindow(windowScene: scene)
    window.frame = scene.coordinateSpace.bounds
    window.rootViewController = UIViewController()
    window.windowLevel = .alert + 1
    return window
  }
}
