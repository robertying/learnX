import Foundation
import Testing

@testable import LearnXWindows

/// A user defaults suite of the test's own, emptied first: Swift Testing runs a suite's tests in parallel, so a
/// shared one would let one test's reset or write land between another's write and read.
private func testDefaults(_ name: String = #function) -> UserDefaults {
  let suite = "io.robertying.learnx.tests.windows.\(name)"
  UserDefaults().removePersistentDomain(forName: suite)
  return UserDefaults(suiteName: suite)!
}

struct WindowFrameAutosaveTests {
  private let screen = CGSize(width: 1512, height: 982)

  @Test func savesAFrameAndReadsItBack() {
    let defaults = testDefaults()
    #expect(WindowFrameAutosave.savedFrame(in: defaults) == nil)
    let frame = CGRect(x: 120, y: 80, width: 1100, height: 720)
    WindowFrameAutosave.save(frame, screen: screen, in: defaults)
    #expect(WindowFrameAutosave.savedFrame(in: defaults) == frame)
  }

  @Test func keepsTheLastFrameOverFullScreenOrAnEmptyOne() {
    let defaults = testDefaults()
    let frame = CGRect(x: 120, y: 80, width: 1100, height: 720)
    WindowFrameAutosave.save(frame, screen: screen, in: defaults)
    WindowFrameAutosave.save(CGRect(origin: .zero, size: screen), screen: screen, in: defaults)
    WindowFrameAutosave.save(.zero, screen: screen, in: defaults)
    #expect(WindowFrameAutosave.savedFrame(in: defaults) == frame)
  }

  @Test func ignoresAnUnusableValue() {
    let defaults = testDefaults()
    defaults.set("not a rect", forKey: WindowFrameAutosave.key)
    #expect(WindowFrameAutosave.savedFrame(in: defaults) == nil)
  }

  @Test func leavesAWindowTheSystemPlacedClearOfTheOthers() {
    let first = CGRect(x: 448, y: 77, width: 1024, height: 768)
    #expect(WindowFrameAutosave.cascaded(first.offsetBy(dx: 29, dy: 29), over: [first]) == nil)
    #expect(WindowFrameAutosave.cascaded(.zero, over: [.zero]) == nil)
  }

  @Test func movesAWindowOpenedOverAnotherDownTheCascade() {
    let first = CGRect(x: 477, y: 106, width: 1024, height: 768)
    let second = CGRect(x: 477, y: 106, width: 800, height: 600)
    #expect(WindowFrameAutosave.cascaded(second, over: [first]) == CGRect(x: 506, y: 135, width: 800, height: 600))
    // Past the windows already down the cascade too.
    let third = first.offsetBy(dx: 29, dy: 29)
    #expect(
      WindowFrameAutosave.cascaded(second, over: [first, third]) == CGRect(x: 535, y: 164, width: 800, height: 600)
    )
  }
}
