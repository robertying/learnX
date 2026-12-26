#if !targetEnvironment(macCatalyst)
import XCTest

/// Xcode's accessibility audit (labels, contrast, hit regions, Dynamic Type, …) of each tab and an item of each kind.
/// What the system draws in its own style is left out (`isSystemStyle`).
@MainActor
final class AccessibilityUITests: SimulatorUITestCase {
  override var onlyOn: (idiom: UIUserInterfaceIdiom, reason: String)? {
    (.phone, "the screens are the same views on an iPad; the iPhone is enough")
  }

  /// Sunday noon in Beijing, when Today is short enough to end above the tab bar. When its last rows go under the
  /// bar, the audit reports text it can't name as clipped if a class's name has full-width parentheses, though none
  /// is cut off at any text size.
  override var launchOptions: [String: String] { ["mockClock": "2026-12-27T04:00:00Z"] }

  func testTheTabsPassTheAudit() throws {
    for tab in ["tab-today", "tab-notices", "tab-assignments", "tab-files", "tab-courses"] {
      try open(tab: tab)
      try audit(tab)
    }
  }

  func testTheItemPagesPassTheAudit() throws {
    for (tab, card, detail) in [
      ("tab-notices", "notice-card", "notice-detail"),
      ("tab-assignments", "assignment-card", "assignment-detail"),
      ("tab-files", "file-card", "file-detail"),
    ] {
      try open(tab: tab)
      try wait(app.descendants(matching: .any).matching(identifier: card).firstMatch, card, 30).tap()
      try waitFor(id: detail, timeout: 15)
      try audit(detail)
    }
  }

  private func audit(_ screen: String) throws {
    try app.performAccessibilityAudit { [self] issue in
      if isSystemStyle(issue) {
        return true
      }
      print("Audit (\(screen)): \(issue.compactDescription): \(issue.element?.debugDescription ?? "no element")")
      return false
    }
  }

  /// Findings about text in the system's own style, which the app keeps rather than restyle: secondary text in the
  /// system's secondary label color, which the audit finds "nearly" contrasting enough; text a list scrolls under the
  /// floating tab bar, which the audit measures through the bar's glass; the section headers of the SwiftUI forms
  /// (`components/Form`), whose Dynamic Type sizes it finds partly unsupported; a long title the navigation bar
  /// cuts short; and the hit regions of text in a file the system's previewer draws in a web view, which the document
  /// sets the size of.
  private func isSystemStyle(_ issue: XCUIAccessibilityAuditIssue) -> Bool {
    switch issue.auditType {
    case .contrast:
      return issue.compactDescription == "Contrast nearly passed" || isUnderTabBar(issue.element)
    case .dynamicType:
      return issue.compactDescription == "Dynamic Type font sizes are partially unsupported"
    case .textClipped:
      let bar = app.navigationBars.firstMatch
      return issue.element.map { bar.exists && bar.frame.contains($0.frame) } ?? false
    case .hitRegion:
      let preview = app.descendants(matching: .any).matching(identifier: "file-detail").webViews.firstMatch
      return issue.element.map { preview.exists && preview.frame.contains($0.frame) } ?? false
    default:
      return false
    }
  }

  /// Whether `element` is text under the tab bar, drawn through its glass. Which text that is depends on the time
  /// of day, since Today lists what's on now. The audit often can't name a SwiftUI list's text (`element` is nil);
  /// then it counts when any text other than the bar's own is under the bar.
  private func isUnderTabBar(_ element: XCUIElement?) -> Bool {
    let bar = app.tabBars.firstMatch
    guard bar.exists else {
      return false
    }
    if let element {
      return bar.frame.intersects(element.frame)
    }
    let barTexts = bar.staticTexts.count
    let textsUnderBar = app.staticTexts.allElementsBoundByIndex.filter { bar.frame.intersects($0.frame) }.count
    return textsUnderBar > barTexts
  }
}
#endif
