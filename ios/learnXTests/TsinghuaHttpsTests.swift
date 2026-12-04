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
}
