#if !targetEnvironment(macCatalyst)
import XCTest

/// The large title of a tab with a list, on an iPhone. UIKit follows the list to collapse the title and to make room
/// for the pull-to-refresh spinner, and loses it when a filter with nothing in it has its empty state before the list
/// (`components/ListPlaceholder.tsx`): no spinner shows on the empty list, and back on a filter with rows, the title
/// stays over them until the app is left and opened again.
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

  func testPullToRefreshShowsTheSpinnerOnAnEmptyFilter() throws {
    guard #available(iOS 26.0, *) else {
      throw XCTSkip("The tabs have large titles from iOS 26 on")
    }
    let bar = try openEmptyFilter(tab: "tab-notices", title: "公告", empty: "暂无公告")
    try checkPullShowsTheSpinner(dragging: app, under: bar)
  }

  private func checkTitleCollapsesAfterAnEmptyFilter(tab id: String, title: String, empty: String) throws {
    guard #available(iOS 26.0, *) else {
      throw XCTSkip("The tabs have large titles from iOS 26 on")
    }
    let bar = try openEmptyFilter(tab: id, title: title, empty: empty)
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

  /// Opens a tab on a filter with nothing in it, and returns its navigation bar.
  private func openEmptyFilter(tab id: String, title: String, empty: String) throws -> XCUIElement {
    try open(tab: id)
    if try abs(tab("tab-today").frame.midX - tab("tab-notices").frame.midX) < 1 {
      throw XCTSkip("Beside a tab bar down the side (the closed iPhone Duo), the title has no collapsed form")
    }
    let bar = try waitFor(idMatching: title)
    XCTAssertEqual(bar.elementType, .navigationBar)

    try pick(filter: "已屏蔽")
    if id == "tab-courses" {
      try unhideCourse(until: empty)
    }
    try waitFor(containing: empty)
    // UIKit looks for the list again as the tab comes back, with the empty state on screen. It can do so without
    // leaving the tab, but not every time.
    try open(tab: "tab-today")
    try open(tab: id)
    try waitFor(containing: empty)
    return bar
  }

  /// Unhides the course the mock account starts with hidden, from its card's menu. It stays unhidden while the app is
  /// installed, so a later run may find the filter empty already.
  private func unhideCourse(until empty: String) throws {
    if element(NSPredicate(format: "label == %@", empty)).waitForExistence(timeout: 5) {
      return
    }
    try waitFor(id: "course-card").press(forDuration: 1)
    try wait(app.buttons["取消屏蔽"], "取消屏蔽", 10).tap()
  }

  /// Picks a filter in the header's menu, whose items' labels start with the filter's name.
  private func pick(filter name: String) throws {
    try wait(app.navigationBars.buttons["筛选"], "筛选", 10).tap()
    try wait(app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch, name, 10).tap()
  }
}
#endif
