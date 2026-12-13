#if !targetEnvironment(macCatalyst)
import XCTest

/// Xcode's accessibility audit (labels, contrast, hit regions, Dynamic Type, …) of each tab and an item of each kind.
/// What the system draws in its own style is left out (`isSystemStyle`).
@MainActor
final class AccessibilityUITests: SimulatorUITestCase {
  override var onlyOn: (idiom: UIUserInterfaceIdiom, reason: String)? {
    (.phone, "the screens are the same views on an iPad; the iPhone is enough")
  }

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
  /// system's secondary label color, which the audit finds "nearly" contrasting enough; the section headers of the
  /// SwiftUI forms (`components/Form`), whose Dynamic Type sizes it finds partly unsupported; and a long title the
  /// navigation bar cuts short.
  private func isSystemStyle(_ issue: XCUIAccessibilityAuditIssue) -> Bool {
    switch issue.auditType {
    case .contrast:
      return issue.compactDescription == "Contrast nearly passed"
    case .dynamicType:
      return issue.compactDescription == "Dynamic Type font sizes are partially unsupported"
    case .textClipped:
      let bar = app.navigationBars.firstMatch
      return issue.element.map { bar.exists && bar.frame.contains($0.frame) } ?? false
    default:
      return false
    }
  }
}
#endif
