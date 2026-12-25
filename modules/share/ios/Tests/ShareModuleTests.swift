import ExpoModulesCore
import Testing
import UIKit

@testable import LearnXShare

/// The module as JS calls it. The test host has no app group, so it never finds a shared file there.
@MainActor
@Suite(.serialized) struct ShareModuleTests {
  @Test func findsNoInboxWithoutTheAppGroup() {
    #expect(ShareModule.inbox == nil)
    #expect(ShareModule.takeSharedItem() == nil)
    #expect(ShareModule.getSharedFilesDirectory() == nil)
  }

  @Test func listensForSharedLinksWhileJSDoes() {
    let module = ShareModule(appContext: AppContext())
    var waiting: [[String: String]] = [["name": "a.pdf"], ["name": "b.pdf"]]
    module.take = { waiting.isEmpty ? nil : waiting.removeFirst() }
    var sent: [String?] = []
    module.send = { name, body in sent.append(name == "onShare" ? body["name"] as? String : name) }
    let openLink = { NotificationCenter.default.post(name: ShareAppDelegateSubscriber.notification, object: nil) }

    module.startObserving()
    openLink()
    module.stopObserving()
    openLink()
    #expect(sent == ["a.pdf"])
    #expect(waiting == [["name": "b.pdf"]])

    // With nothing waiting, nothing is sent.
    module.take = { nil }
    module.startObserving()
    openLink()
    module.stopObserving()
    #expect(sent == ["a.pdf"])
  }

  @Test func refusesToSaveWithNoWindowToAskIn() async throws {
    // No window is the target in the test host, so there is none to present the save panel from.
    #expect(ShareModule.presenter() == nil)
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("save-test.txt")
    await #expect(throws: NoWindowError.self) {
      try await ShareModule.saveFile(url)
    }
  }

  @Test func saysWhyItCannotAsk() {
    #expect(NoWindowError().errorDescription == "No window to ask where to save in")
  }

  @Test(arguments: [("learnx://", true), ("learnx://assignment/1", true), ("https://learn.tsinghua.edu.cn", false)])
  func postsForLearnXLinks(link: String, posts: Bool) throws {
    let posted = Flag()
    let observer = NotificationCenter.default.addObserver(
      forName: ShareAppDelegateSubscriber.notification,
      object: nil,
      queue: nil
    ) { _ in posted.value = true }
    defer { NotificationCenter.default.removeObserver(observer) }

    let handled = ShareAppDelegateSubscriber().application(UIApplication.shared, open: try #require(URL(string: link)))

    // Never claims the link: React Native's Linking handles it.
    #expect(!handled)
    #expect(posted.value == posts)
  }
}

final class Flag: @unchecked Sendable {
  var value = false
}
