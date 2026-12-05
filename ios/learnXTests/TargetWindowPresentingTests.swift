import ObjectiveC
import Testing
import UIKit

@testable import learnX
internal import LearnXWindows

/// The app has launched, so `TargetWindowPresenting.start()` has swapped React Native's presenters.
@MainActor
@Suite(.serialized) struct TargetWindowPresentingTests {
  private func scene() throws -> UIWindowScene {
    try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
  }

  private func overrideClass() throws -> AnyClass {
    try #require(NSClassFromString(TargetWindowPresenting.overrideClassName))
  }

  /// `+[RCTUtilsUIOverride hasPresentedViewController]`, which `RCTPresentedViewController()` asks first.
  private func hasPresented() throws -> Bool {
    let cls = try overrideClass()
    let method = try #require(class_getClassMethod(cls, TargetWindowPresenting.hasPresentedSelector))
    typealias HasPresented = @convention(c) (AnyClass, Selector) -> Bool
    let imp = unsafeBitCast(method_getImplementation(method), to: HasPresented.self)
    return imp(cls, TargetWindowPresenting.hasPresentedSelector)
  }

  /// `+[RCTUtilsUIOverride presentedViewController]`, what `RCTPresentedViewController()` then returns.
  private func presented() throws -> UIViewController? {
    let cls = try overrideClass()
    return (cls as AnyObject).perform(TargetWindowPresenting.presentedSelector)?.takeUnretainedValue()
      as? UIViewController
  }

  private func alert() throws -> UIViewController {
    let alertClass = try #require(NSClassFromString(TargetWindowPresenting.alertClassName) as? UIViewController.Type)
    return alertClass.init()
  }

  @Test func findsWhatItSwaps() throws {
    let cls = try overrideClass()
    #expect(class_getClassMethod(cls, TargetWindowPresenting.hasPresentedSelector) != nil)
    #expect(class_getClassMethod(cls, TargetWindowPresenting.presentedSelector) != nil)
    let alertClass = try #require(NSClassFromString(TargetWindowPresenting.alertClassName))
    #expect(class_getInstanceMethod(alertClass, TargetWindowPresenting.showSelector) != nil)
    #expect(class_getInstanceVariable(alertClass, "_\(TargetWindowPresenting.alertWindowKey)") != nil)
  }

  @Test func presentsFromTheTargetWindow() throws {
    let scene = try scene()
    WindowTracker.setTarget(scene)
    let presenter = WindowTracker.presenter()
    #expect(try hasPresented() == (presenter != nil))
    #expect(try presented() === presenter)
  }

  @Test func leavesReactNativesChoiceWithNoTargetOnScreen() throws {
    WindowTracker.setTarget("another-window")
    #expect(try hasPresented() == false)
    #expect(try presented() == nil)
  }

  @Test func makesAnAlertsWindowInTheTargetWindowsScene() throws {
    let scene = try scene()
    WindowTracker.setTarget(scene)
    let alert = try alert()
    #expect(!TargetWindowPresenting.hasAlertWindow(alert))

    TargetWindowPresenting.prepareAlertWindow(for: alert)
    guard WindowTracker.targetScene() != nil else {
      // The test host's scene isn't on screen: nothing to show the alert in.
      #expect(!TargetWindowPresenting.hasAlertWindow(alert))
      return
    }
    let window = try #require(alert.value(forKey: TargetWindowPresenting.alertWindowKey) as? UIWindow)
    #expect(window.windowScene === scene)

    // An alert that has its window keeps it.
    TargetWindowPresenting.prepareAlertWindow(for: alert)
    #expect(alert.value(forKey: TargetWindowPresenting.alertWindowKey) as? UIWindow === window)
  }

  @Test func leavesAnAlertToReactNativeWithNoTargetOnScreen() throws {
    WindowTracker.setTarget("another-window")
    let alert = try alert()
    TargetWindowPresenting.prepareAlertWindow(for: alert)
    #expect(!TargetWindowPresenting.hasAlertWindow(alert))
  }

  @Test func showsAlertsFromASheet() async throws {
    #expect(TargetWindowPresenting.sheetPresenter(over: nil) == nil)

    let window = UIWindow(windowScene: try scene())
    let root = UIViewController()
    window.rootViewController = root
    window.makeKeyAndVisible()
    defer { window.isHidden = true }
    #expect(TargetWindowPresenting.sheetPresenter(over: root) == nil)

    let sheet = UIViewController()
    sheet.modalPresentationStyle = .pageSheet
    await withCheckedContinuation { done in root.present(sheet, animated: false) { done.resume() } }
    #expect(TargetWindowPresenting.sheetPresenter(over: sheet) === sheet)
    await withCheckedContinuation { done in root.dismiss(animated: false) { done.resume() } }
  }

  @Test func makesTheAlertWindowAsReactNativeDoes() throws {
    let scene = try scene()
    let window = TargetWindowPresenting.alertWindow(in: scene)
    #expect(window.windowScene === scene)
    #expect(window.frame == scene.coordinateSpace.bounds)
    #expect(window.rootViewController != nil)
    #expect(window.windowLevel == .alert + 1)
  }
}
