#if !targetEnvironment(macCatalyst)
import XCTest

/// `.maestro/11-links.yaml` on iOS, where a flow can't open a link without tapping the system's "Open in “learnX”?"
/// alert by position: the `learnx://` links that widget rows, notifications and Spotlight results open
/// (`helpers/openTarget`, `hooks/useLinkTaps`), sent to the running app, and one that launches it. The ids are mock
/// items' (checked by `scripts/__tests__/e2eLinks.test.ts`).
@MainActor
final class LinkOpeningUITests: SimulatorUITestCase {
  override var onlyOn: (idiom: UIUserInterfaceIdiom, reason: String)? {
    (.phone, "links open the same way on an iPad; the iPhone is enough")
  }

  func testOpensItemsFromLinks() throws {
    for (link, id) in [
      ("learnx://notice/26ef84e76d60efc1016d000000000001", "notice-detail"),
      ("learnx://assignment/26ef84e76db3f55b016d000000000001", "assignment-detail"),
      ("learnx://file/2016310501_KJ_173100010b5f1dcc2-f77a-4cca-be0f-95808af85d82", "file-detail"),
      ("learnx://today", "today"),
    ] {
      try open(link: link)
      try waitFor(id: id, timeout: 15)
    }
  }

  /// A link that launches the app opens its item once the app has started, logged in from the saved login.
  func testALinkLaunchesTheAppAtItsItem() throws {
    app.terminate()
    app.open(try XCTUnwrap(URL(string: "learnx://assignment/26ef84e76db3f55b016d000000000001")))
    try waitFor(id: "assignment-detail", timeout: 30)
  }
}
#endif
