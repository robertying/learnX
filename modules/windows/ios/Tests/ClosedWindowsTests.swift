import Testing
import UIKit

@testable import LearnXWindows

@MainActor
struct ClosedWindowsTests {
  private let notificationCenter = NotificationCenter()
  private let closedWindows = ClosedWindows()

  init() {
    closedWindows.start(notificationCenter: notificationCenter)
  }

  @Test func destroysTheSessionOfAWindowThatCloses() {
    #expect(closedWindows.destroysSession())
  }

  @Test func keepsTheSessionsOfTheWindowsOpenWhenTheAppTerminates() {
    notificationCenter.post(name: UIApplication.willTerminateNotification, object: nil)
    #expect(!closedWindows.destroysSession())
  }
}
