import Foundation
import ObjectiveC
import Testing

@testable import learnX

@Suite struct TsinghuaHttpsTests {
  @Test func recognizesTsinghuaHosts() {
    #expect(TsinghuaHttps.isTsinghuaHost("tsinghua.edu.cn"))
    #expect(TsinghuaHttps.isTsinghuaHost("ZHJW.cic.tsinghua.edu.cn"))
    #expect(!TsinghuaHttps.isTsinghuaHost("nottsinghua.edu.cn"))
    #expect(!TsinghuaHttps.isTsinghuaHost("tsinghua.edu.cn.example.com"))
  }

  @Test func upgradesTheRegistrarSignInRedirect() {
    let url = URL(string: "http://zhjw.cic.tsinghua.edu.cn/")!
    #expect(TsinghuaHttps.upgraded(url)?.absoluteString == "https://zhjw.cic.tsinghua.edu.cn/")
  }

  @Test func keepsPathQueryAndOtherPorts() {
    #expect(
      TsinghuaHttps.upgraded(URL(string: "http://learn.tsinghua.edu.cn:80/f/a?b=c")!)?.absoluteString
        == "https://learn.tsinghua.edu.cn/f/a?b=c"
    )
    #expect(
      TsinghuaHttps.upgraded(URL(string: "http://id.tsinghua.edu.cn:8080/x")!)?.absoluteString
        == "https://id.tsinghua.edu.cn:8080/x"
    )
  }

  @Test func leavesOtherURLsAlone() {
    #expect(TsinghuaHttps.upgraded(URL(string: "https://zhjw.cic.tsinghua.edu.cn/")!) == nil)
    #expect(TsinghuaHttps.upgraded(URL(string: "http://example.com/")!) == nil)
  }

  /// Catches React Native renaming the handler or its redirect method, which would leave install() doing nothing.
  @Test func reactNativeStillHasTheRedirectHandler() {
    let handler = NSClassFromString(TsinghuaHttps.handlerClass)
    #expect(handler != nil)
    #expect(class_getInstanceMethod(handler, TsinghuaHttps.redirectSelector) != nil)
  }

  /// Runs the wrapped method of a real handler, as URLSession does for a redirect: React Native's own handling gets
  /// the https request.
  @Test func reactNativeFollowsTheUpgradedRedirect() throws {
    TsinghuaHttps.install()
    let handlerClass = try #require(NSClassFromString(TsinghuaHttps.handlerClass) as? NSObject.Type)
    let handler = handlerClass.init()
    let http = URL(string: "http://zhjw.cic.tsinghua.edu.cn/")!
    let signIn = URL(string: "https://zhjw.cic.tsinghua.edu.cn/j_acegi_login.do")!
    let response = HTTPURLResponse(
      url: signIn, statusCode: 302, httpVersion: "HTTP/1.1", headerFields: ["Location": http.absoluteString]
    )!
    let task = URLSession.shared.dataTask(with: signIn)
    var followed: URL?
    let completion: @convention(block) (NSURLRequest?) -> Void = { followed = $0?.url }
    typealias Redirect = @convention(c) (
      AnyObject, Selector, URLSession, URLSessionTask, HTTPURLResponse, NSURLRequest, AnyObject
    ) -> Void
    let redirect = unsafeBitCast(
      class_getMethodImplementation(handlerClass, TsinghuaHttps.redirectSelector), to: Redirect.self
    )
    redirect(
      handler, TsinghuaHttps.redirectSelector, URLSession.shared, task, response, NSURLRequest(url: http),
      completion as AnyObject
    )
    #expect(followed?.absoluteString == "https://zhjw.cic.tsinghua.edu.cn/")
  }
}
