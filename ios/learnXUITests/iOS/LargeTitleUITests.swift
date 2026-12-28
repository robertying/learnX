#if !targetEnvironment(macCatalyst)
import XCTest

/// The large title of a tab with a list, on an iPhone. UIKit follows the list to collapse the title, and lost it when a
/// filter with nothing in it put its empty state in front of the list (`components/ListPlaceholder.tsx`): back on a
/// filter with rows, the title stayed over them until the app was left and opened again.
@MainActor
final class LargeTitleUITests: SimulatorUITestCase {
  override var onlyOn: (idiom: UIUserInterfaceIdiom, reason: String)? {
    (.phone, "The lists are the same on an iPad; the iPhone is enough")
  }

  func testTitleCollapsesAfterAnEmptyFilterOnNotices() throws {
    try checkTitleCollapsesAfterAnEmptyFilter(tab: "tab-notices", title: "公告", empty: "暂无公告")
  }

  /// Courses has a list of its own kind, mounted again for each filter.
  func testTitleCollapsesAfterAnEmptyFilterOnCourses() throws {
    try checkTitleCollapsesAfterAnEmptyFilter(tab: "tab-courses", title: "课程", empty: "暂无课程")
  }

  private func checkTitleCollapsesAfterAnEmptyFilter(tab id: String, title: String, empty: String) throws {
    guard #available(iOS 26.0, *) else {
      throw XCTSkip("The tabs have large titles from iOS 26 on")
    }
    try open(tab: id)
    if try abs(tab("tab-today").frame.midX - tab("tab-notices").frame.midX) < 1 {
      throw XCTSkip("Beside a tab bar down the side (the closed iPhone Duo), the title has no collapsed form")
    }
    let bar = try waitFor(idMatching: title)
    XCTAssertEqual(bar.elementType, .navigationBar)

    try pick(filter: "已屏蔽")
    try waitFor(containing: empty)
    try pick(filter: "全部")
    XCTAssertTrue(element(NSPredicate(format: "label == %@", empty)).waitForNonExistence(timeout: 10))

    // The large title's row is part of the bar, which shrinks to its top row as the title collapses.
    let expanded = bar.frame.height
    app.swipeUp()
    let collapsed = XCTNSPredicateExpectation(
      predicate: NSPredicate { _, _ in MainActor.assumeIsolated { bar.frame.height < expanded - 30 } }, object: nil)
    XCTAssertEqual(
      XCTWaiter().wait(for: [collapsed], timeout: 5), .completed, "the large title didn't collapse into the bar")
  }

  /// Picks a filter in the header's menu, whose items' labels start with the filter's name.
  private func pick(filter name: String) throws {
    try wait(app.navigationBars.buttons["筛选"], "筛选", 10).tap()
    try wait(app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch, name, 10).tap()
  }
}
#endif
