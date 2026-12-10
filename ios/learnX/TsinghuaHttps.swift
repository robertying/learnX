import Foundation
import ObjectiveC

/// Follows a redirect to plain http on a Tsinghua server over https instead. On campus the registrar's sign-in
/// (zhjw.cic.tsinghua.edu.cn/j_acegi_login.do) redirects to http://zhjw.cic.tsinghua.edu.cn/, which App Transport
/// Security refuses; the same address answers over https. Off campus, WebVPN rewrites such redirects itself. React
/// Native's fetch follows redirects in RCTHTTPRequestHandler, which this wraps. Android does the same in
/// TsinghuaHttps.kt.
enum TsinghuaHttps {
  static func isTsinghuaHost(_ host: String) -> Bool {
    let host = host.lowercased()
    return host == "tsinghua.edu.cn" || host.hasSuffix(".tsinghua.edu.cn")
  }

  /// Where a redirect to `url` should go instead, or nil to follow it as is.
  static func upgraded(_ url: URL) -> URL? {
    guard url.scheme?.lowercased() == "http", let host = url.host(), isTsinghuaHost(host),
      var components = URLComponents(url: url, resolvingAgainstBaseURL: true)
    else {
      return nil
    }
    components.scheme = "https"
    // http's default port becomes https's default; any other stays.
    if components.port == 80 {
      components.port = nil
    }
    return components.url
  }

  /// React Native's redirect handler, as of React Native 0.89.
  static let handlerClass = "RCTHTTPRequestHandler"
  static let redirectSelector = NSSelectorFromString(
    "URLSession:task:willPerformHTTPRedirection:newRequest:completionHandler:"
  )

  /// Call once as the app launches, before React Native sends a request.
  static func install() {
    _ = upgradeRedirects
  }

  private static let upgradeRedirects: Void = {
    guard let handler = NSClassFromString(handlerClass),
      let method = class_getInstanceMethod(handler, redirectSelector)
    else {
      return
    }
    let selector = redirectSelector
    typealias Redirect = @convention(c) (
      AnyObject, Selector, URLSession, URLSessionTask, HTTPURLResponse, NSURLRequest, AnyObject
    ) -> Void
    let original = unsafeBitCast(method_getImplementation(method), to: Redirect.self)
    let upgrading: @convention(block) (
      AnyObject, URLSession, URLSessionTask, HTTPURLResponse, NSURLRequest, AnyObject
    ) -> Void = { handler, session, task, response, request, completion in
      guard let url = request.url, let https = upgraded(url),
        let next = request.mutableCopy() as? NSMutableURLRequest
      else {
        original(handler, selector, session, task, response, request, completion)
        return
      }
      next.url = https
      original(handler, selector, session, task, response, next, completion)
    }
    method_setImplementation(method, imp_implementationWithBlock(upgrading))
  }()
}
