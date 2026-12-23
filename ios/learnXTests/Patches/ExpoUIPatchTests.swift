internal import ExpoModulesCore
internal import ExpoUI
import SwiftUI
import Testing
import UIKit

@testable internal import ExpoWidgets

/// What patches/@expo__ui@58.2.1.patch changes on iOS: a `Button` takes its role from `buttonRole`, which JS sends
/// because React Native reads a host view's `role` prop as an accessibility role and logs "Unsupported Role value" for
/// SwiftUI's roles. `role` still works for widget layouts, which send it as is. And an `alignmentGuide` can count from a
/// view's trailing edge.
@MainActor
@Suite struct ExpoUIPatchTests {
  private func props(_ rawProps: [String: Any]) throws -> ExpoUI.ButtonProps {
    try ExpoUI.ButtonProps(rawProps: rawProps, context: AppContext())
  }

  @Test func buttonRoleSetsTheRole() throws {
    #expect(try props(["buttonRole": "destructive"]).nativeRole == .destructive)
    #expect(try props(["buttonRole": "cancel"]).nativeRole == .cancel)
  }

  @Test func roleStillWorks() throws {
    #expect(try props(["role": "destructive"]).nativeRole == .destructive)
  }

  @Test func noRoleIsNone() throws {
    #expect(try props([:]).nativeRole == nil)
    #expect(try props(["buttonRole": "default"]).nativeRole == nil)
  }

  private func image(_ view: some View) throws -> Data {
    let renderer = ImageRenderer(content: view.frame(width: 240, height: 80, alignment: .leading))
    renderer.scale = 2
    let image = try #require(renderer.uiImage)
    return try #require(image.pngData())
  }

  @Test(arguments: [["label": "Delete"], ["label": "Delete", "systemImage": "trash"], [:]])
  func aButtonIsDrawnInItsRole(props labels: [String: String]) throws {
    func button(_ role: [String: Any]) throws -> Data {
      try image(ExpoUI.Button(props: props(role.merging(labels) { $1 })))
    }
    #expect(try button(["buttonRole": "destructive"]) == button(["role": "destructive"]))
    #expect(try button(["buttonRole": "destructive"]) != button([:]))
  }

  @Test func alignmentGuideCountsFromTheTrailingEdge() throws {
    // Moves the box by where its leading guide is.
    func row(_ guide: [String: Any]) throws -> Data {
      let box: [String: Any] = [
        "type": "TextView",
        "props": [
          "text": "Box",
          "modifiers": [
            ["$type": "frame", "width": 60],
            ["$type": "alignmentGuide", "guide": "leading"].merging(guide) { $1 },
          ],
        ],
      ]
      let line: [String: Any] = ["type": "TextView", "props": ["text": "A longer line of text"]]
      // Rendered as a widget's layout is.
      let stack: [String: Any] = ["type": "VStackView", "props": ["alignment": "leading", "children": [line, box]]]
      let child = WidgetsViewRenderer(
        name: "Test", kind: .widget, node: stack, entryIndex: nil, environmentString: nil
      ).render()
      return try image(AnyView(child))
    }
    #expect(try row(["value": 10, "fromTrailing": true]) == row(["value": 50]))
    #expect(try row(["value": 10]) != row(["value": 50]))
  }
}
