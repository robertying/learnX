import SwiftUI
import Testing
import UIKit

@testable internal import ExpoWidgets

/// What patches/expo-widgets@58.0.34.patch adds to widget layouts on iOS: a `ViewThatFitsView` node (SwiftUI's
/// ViewThatFits), the extension's locale in a layout's environment, and which scheduled Live Activities a later one
/// takes over from and which notifications one clears. Nodes are rendered by their type name, as a widget's layout is,
/// and compared as images with what they should show.
@MainActor
@Suite struct ExpoWidgetsPatchTests {
  private let size = CGSize(width: 200, height: 40)

  private func text(_ text: String) -> [String: Any] {
    ["type": "TextView", "props": ["text": text]]
  }

  private func image(_ node: [String: Any]) throws -> UIImage {
    let child = WidgetsViewRenderer(name: "Test", kind: .widget, node: node, entryIndex: nil, environmentString: nil)
      .render()
    let renderer = ImageRenderer(
      content: AnyView(child)
        .frame(width: size.width, height: size.height, alignment: .leading)
        .environment(\.locale, Locale(identifier: "en_US"))
    )
    renderer.scale = 2
    return try #require(renderer.uiImage)
  }

  private func same(_ node: [String: Any], _ expected: [String: Any]) throws -> Bool {
    try image(node).pngData() == image(expected).pngData()
  }

  @Test func viewThatFitsShowsTheFirstChildThatFits() throws {
    let node: [String: Any] = [
      "type": "ViewThatFitsView", "props": ["children": [text("Fits"), text("Second")]],
    ]
    #expect(try same(node, text("Fits")))
  }

  @Test func viewThatFitsFallsBackToAChildThatFits() throws {
    let long = text("A line far too long for the width it has")
    let node: [String: Any] = ["type": "ViewThatFitsView", "props": ["children": [long, text("Short")]]]
    #expect(try same(node, text("Short")))
  }

  @Test func viewThatFitsInWidthAloneShowsAChildTooTall() throws {
    // Fits in width, but not in height with its five lines.
    let tall = text("1\n2\n3\n4\n5")
    var props: [String: Any] = ["children": [tall, text("Short")]]
    #expect(try same(["type": "ViewThatFitsView", "props": props], text("Short")))
    props["axes"] = "horizontal"
    #expect(try same(["type": "ViewThatFitsView", "props": props], tall))
  }

  @Test func viewThatFitsInWidthLeavesOutAChildTooWide() throws {
    let long = text("A line far too long for the width it has")
    let node: [String: Any] = [
      "type": "ViewThatFitsView", "props": ["axes": "horizontal", "children": [long, text("Short")]],
    ]
    #expect(try same(node, text("Short")))
  }

  @Test func environmentHasTheLocale() {
    var environment = EnvironmentValues()
    environment.locale = Locale(identifier: "zh-Hans_CN")
    // Foundation may canonicalize the identifier (iOS 27 gives "zh_CN"); the
    // layouts only look at the language prefix.
    let locale = getWidgetEnvironment(environment: environment)["locale"] as? String
    #expect(locale == environment.locale.identifier)
    #expect(locale?.hasPrefix("zh") == true)
  }

  private func running(
    _ id: String, name: String = "Class", at seconds: TimeInterval?
  ) -> LiveActivitySuccession.Running {
    .init(id: id, name: name, startDate: seconds.map(Date.init(timeIntervalSince1970:)))
  }

  @Test func theLatestScheduledActivityReplacesTheOnesBeforeIt() {
    let activities = [running("second", at: 20), running("third", at: 30), running("first", at: 10)]
    #expect(LiveActivitySuccession.replaced(activities) == ["second", "first"])
  }

  @Test func activitiesOfAnotherNameOrWithoutAStartAreKept() {
    let activities = [running("a", at: 10), running("b", name: "Other", at: 20), running("c", at: nil)]
    #expect(LiveActivitySuccession.replaced(activities).isEmpty)
  }

  @Test func onlyNotificationsOfTheStartedActivityAreCleared() {
    let delivered = ["class-reminder:a:10:130", "class-reminder:a:100:130", "class-reminder:b:10:130", "other"]
    #expect(
      LiveActivitySuccession.cleared(delivered, startingWith: ["class-reminder:a:10:"]) == ["class-reminder:a:10:130"]
    )
    #expect(LiveActivitySuccession.cleared(delivered, startingWith: []).isEmpty)
  }
}
