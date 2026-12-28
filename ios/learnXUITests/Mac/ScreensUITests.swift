#if targetEnvironment(macCatalyst)
import XCTest

/// `.maestro/07-screens.yaml`: the screens the other tests don't reach (the timetable, an assignment's submission
/// page, a course's information, its courseX page and one of its file categories, every course's courseX, every Settings page and
/// What's New), each checked by its id.
@MainActor
final class ScreensUITests: LearnXUITestCase {
  func testOpensTheSchedule() throws {
    try open(tab: "tab-today")
    try waitFor(id: "today-schedule").click()
    try waitFor(id: "schedule")
  }

  /// Pushed beside the assignment on the Mac (a sheet on iOS), and left without sending (the assignment takes online
  /// submissions).
  func testOpensTheSubmissionSheet() throws {
    try open(tab: "tab-assignments")
    try open(card: "assignment-card", "MOCK_ASSIGNMENT", detail: "assignment-detail")
    try waitFor(label: "T_submit").click()
    try waitFor(id: "assignmentSubmission")
    try waitFor(id: "pickAttachment")
    try back()
    waitForAbsence(id: "assignmentSubmission")
  }

  /// When and where the course meets, then its courseX page, each pushed beside the course on the Mac (sheets on iOS). A mock course isn't on courseX, so the page says Not Found.
  func testOpensACoursesInformation() throws {
    try open(tab: "tab-courses")
    try open(card: "course-card", "MOCK_COURSE", detail: "course-detail")
    try waitFor(label: "T_courseInformation").click()
    try waitFor(id: "course-information")
    try waitFor(id: "course-information-courseX").click()
    try waitFor(id: "courseXReload")
    try back()
    waitForAbsence(id: "courseXReload")
    try waitFor(id: "course-information")
    try back()
    waitForAbsence(id: "course-information")
  }

  func testOpensACategoryOfACoursesFiles() throws {
    try open(tab: "tab-courses")
    try open(card: "course-card", "MOCK_COURSE", detail: "course-detail")
    let tabs = try waitFor(id: "course-tabs")
    let files = tabs.descendants(matching: .any).matching(predicate("T_files", "==", ["label", "title"])).firstMatch
    try wait(files, "the course's Files tab", 5).click()
    try waitFor(id: "file-category").click()
    let category = try waitFor(id: "course-file-category")
    try wait(category.descendants(matching: .any)["file-card"].firstMatch, "a file in the category", 5)
    try back()
    waitForAbsence(id: "course-file-category")
  }

  /// Every course's courseX, from the Courses list's More menu: about the whole app, not the open course, so a page
  /// sheet over the window rather than pushed beside the course, and closed with its Close button.
  func testOpensEveryCoursesInformation() throws {
    try open(tab: "tab-courses")
    try waitFor(label: "T_more").click()
    try menuItem("T_courseX").click()
    _ = try wait(app.sheets.descendants(matching: .any).matching(identifier: "courseXReload").firstMatch,
      "courseX in a sheet", 10)
    try close()
    waitForAbsence(id: "courseXReload")
  }

  /// Every Settings page apart from Changelog and About (`SettingsUITests`). Swipe actions are set on iOS and
  /// Android, not on the Mac.
  func testOpensEverySettingsPage() throws {
    for (row, page) in [
      ("settings-semester", "semester-selection"),
      ("settings-notifications", "notification-settings"),
      ("settings-calendar", "calendar-settings"),
      ("settings-downloads", "downloads"),
      ("settings-course-sharing", "course-information-sharing"),
      ("settings-maintainer", "maintainer"),
      ("settings-help", "help"),
    ] {
      try openSetting(row, page: page)
    }
    XCTAssertFalse(element(id: "settings-swipe-actions").exists, "Swipe Actions shows on the Mac")

    // What's New opens as a sheet over Settings; Continue closes it.
    try waitFor(id: "settings-whats-new").click()
    try waitFor(id: "whats-new")
    try waitFor(id: "whats-new-continue").click()
    waitForAbsence(id: "whats-new")
  }
}
#endif
