internal import ExpoModulesCore
import SwiftUI
import Testing
import UIKit

@testable internal import ExpoUI

/// What patches/@expo__ui@58.2.1.patch changes in a focused text field: it gives up the keyboard as soon as `blur` is
/// called. React blurs a field right before it removes the field's row, and UIKit aborts when the row it deletes still
/// holds the first responder.
@MainActor
@Suite(.serialized) struct ExpoUIBlurPatchTests {
  @Test(arguments: ["horizontal", "vertical"])
  func aTextFieldResignsAsItBlurs(axis: String) async throws {
    let props = try TextFieldProps(rawProps: ["axis": axis], context: AppContext())
    let field = TextFieldView(props: props)
    try await expectResigned(field, isFocused: { field.textManager.isFocused }, blur: field.blur)
  }

  @Test func aSecureFieldResignsAsItBlurs() async throws {
    let props = try SecureFieldProps(rawProps: [:], context: AppContext())
    let field = SecureFieldView(props: props)
    try await expectResigned(field, isFocused: { field.textManager.isFocused }, blur: field.blur)
  }

  /// Shows the field in a Form, focuses it, and checks that no turn of the run loop passes before it resigns.
  private func expectResigned(_ field: some View, isFocused: () -> Bool, blur: () -> Void) async throws {
    // Run alone, the suite can start before the app's scene connects.
    try await wait { !UIApplication.shared.connectedScenes.isEmpty }
    let scene = try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
    let previous = scene.keyWindow
    let window = UIWindow(windowScene: scene)
    window.rootViewController = UIHostingController(rootView: Form { Section { field } })
    window.makeKeyAndVisible()
    defer {
      window.endEditing(true)
      window.isHidden = true
      window.rootViewController = nil
      previous?.makeKey()
    }

    try await wait { findInput(in: window) != nil }
    let input = try #require(findInput(in: window))
    #expect(input.becomeFirstResponder())
    try await wait { isFocused() }

    blur()
    #expect(!input.isFirstResponder)
    #expect(!isFocused())
  }

  private func findInput(in view: UIView) -> UIView? {
    view is any UITextInput ? view : view.subviews.lazy.compactMap(findInput).first
  }

  private func wait(
    sourceLocation: SourceLocation = #_sourceLocation, until condition: () -> Bool
  ) async throws {
    for _ in 0..<100 where !condition() {
      try await Task.sleep(for: .milliseconds(50))
    }
    try #require(condition(), "timed out", sourceLocation: sourceLocation)
  }
}
