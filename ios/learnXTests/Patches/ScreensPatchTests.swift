import ObjectiveC
import Testing
import UIKit

/// What patches/react-native-screens@4.30.1.patch changes in header items: an empty badge value is the system's
/// indicator dot (in the system red), not an empty pill; a menu without a title gets an empty one; and the line under
/// a Mac header is in the separator color.
/// Its split view and header changes are checked by ios/learnXUITests.
@MainActor
@Suite struct ScreensPatchTests {
  /// RNSBarButtonItem's initializer is only declared for Objective-C++.
  private func barButtonItem(badge: [String: Any]) throws -> UIBarButtonItem {
    let itemClass: AnyClass = try #require(NSClassFromString("RNSBarButtonItem"))
    let selector = NSSelectorFromString("initWithConfig:action:menuAction:imageLoader:")
    let method = try #require(class_getInstanceMethod(itemClass, selector))
    typealias Initializer = @convention(c) (AnyObject, Selector, NSDictionary, AnyObject?, AnyObject?, AnyObject?) ->
      UIBarButtonItem
    let initialize = unsafeBitCast(method_getImplementation(method), to: Initializer.self)
    let allocated = (itemClass as! NSObject.Type).perform(NSSelectorFromString("alloc"))!.takeUnretainedValue()
    return initialize(allocated, selector, ["title": "Settings", "badge": badge] as NSDictionary, nil, nil, nil)
  }

  /// Runs the header's `applyPlatformShadow:` on an opaque appearance and returns its line color.
  private func platformShadow(hidden: Bool = false) throws -> UIColor? {
    let configClass: AnyClass = try #require(NSClassFromString("RNSScreenStackHeaderConfig"))
    let selector = NSSelectorFromString("applyPlatformShadow:")
    let method = try #require(class_getClassMethod(configClass, selector))
    typealias Apply = @convention(c) (AnyClass, Selector, UINavigationBarAppearance) -> Void
    let appearance = UINavigationBarAppearance()
    appearance.configureWithOpaqueBackground()
    if hidden {
      appearance.shadowColor = nil
    }
    unsafeBitCast(method_getImplementation(method), to: Apply.self)(configClass, selector, appearance)
    return appearance.shadowColor
  }

  @Test func headerLineIsTheSeparatorOnMacOnly() throws {
    let opaque = UINavigationBarAppearance()
    opaque.configureWithOpaqueBackground()
    let defaultLine = opaque.shadowColor
    #if targetEnvironment(macCatalyst)
      #expect(try platformShadow() == .separator)
    #else
      #expect(try platformShadow() == defaultLine)
    #endif
    // A hidden line stays hidden.
    #expect(try platformShadow(hidden: true) == nil)
  }

  /// RNSBarButtonItem's menu builder, as a header item's `menu` config reaches it.
  private func menu(_ config: [String: Any]) throws -> UIMenu {
    let itemClass: AnyClass = try #require(NSClassFromString("RNSBarButtonItem"))
    let selector = NSSelectorFromString("initUIMenuWithDict:menuAction:imageLoader:")
    let method = try #require(class_getClassMethod(itemClass, selector))
    typealias Build = @convention(c) (AnyClass, Selector, NSDictionary, AnyObject?, AnyObject?) -> UIMenu
    let build = unsafeBitCast(method_getImplementation(method), to: Build.self)
    return build(itemClass, selector, config as NSDictionary, nil, nil)
  }

  // Before macOS 26, AppKit refuses an NSMenu with a nil title, and the menu never opens.
  @Test func untitledMenuHasAnEmptyTitle() throws {
    let untitled = try menu(["items": [["menuId": "a", "title": "All"], ["items": [["menuId": "b", "title": "B"]]]]])
    #expect(untitled.title == "")
    let section = try #require(untitled.children.last as? UIMenu)
    #expect(section.title == "")
    #expect(try menu(["title": "Show in results", "items": []]).title == "Show in results")
  }

  @Test func emptyBadgeIsTheIndicatorDot() throws {
    guard #available(iOS 26, *) else { return }
    let badge = try #require(try barButtonItem(badge: ["value": "", "style": ["color": 0xFF00FF00]]).badge)
    #expect(badge.stringValue == nil)
    #expect(badge.backgroundColor == nil)
  }

  @Test func badgeWithTextIsAPill() throws {
    guard #available(iOS 26, *) else { return }
    let badge = try #require(try barButtonItem(badge: ["value": "New"]).badge)
    #expect(badge.stringValue == "New")
  }
}
