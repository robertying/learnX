import ObjectiveC
import Testing
import UIKit

/// What patches/react-native-screens@4.31.0.patch changes in header items: an empty badge value is the system's
/// indicator dot (in the system red), not an empty pill; a menu without a title gets an empty one; the line under a Mac
/// header is in the separator color; a header takes a subtitle; and the search bar reports every change of its text and
/// has no Cancel button. Its split view is in ScreensSplitPatchTests.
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

  @available(iOS 26, *)
  @Test func headerShowsTheSubtitle() throws {
    let configClass = try #require(NSClassFromString("RNSScreenStackHeaderConfig") as? UIView.Type)
    let config = configClass.init(frame: .zero)
    config.setValue("Lecture notes", forKey: "title")
    config.setValue("Week 3", forKey: "subtitle")
    let selector = NSSelectorFromString("updateViewController:withConfig:animated:")
    let method = try #require(class_getClassMethod(configClass, selector))
    typealias Update = @convention(c) (AnyClass, Selector, UIViewController, UIView, Bool) -> Void
    let screen = UIViewController()
    let stack = UINavigationController(rootViewController: screen)
    unsafeBitCast(method_getImplementation(method), to: Update.self)(configClass, selector, screen, config, false)
    #expect(stack.topViewController?.navigationItem.title == "Lecture notes")
    #expect(screen.navigationItem.subtitle == "Week 3")
  }

  /// An `RNSSearchBar` that hands the text it reports to JS to `report` instead.
  private func searchBar(report: @escaping (String) -> Void) throws -> (view: UIView, controller: UISearchController) {
    let searchBarClass: AnyClass = try #require(NSClassFromString("RNSSearchBar"))
    let name = "RNSSearchBarReporting\(UUID().uuidString)"
    let reporting: AnyClass = try #require(objc_allocateClassPair(searchBarClass, name, 0))
    let selector = NSSelectorFromString("emitOnChangeTextEventWithText:")
    let method = try #require(class_getInstanceMethod(searchBarClass, selector))
    let block: @convention(block) (AnyObject, NSString) -> Void = { _, text in report(text as String) }
    class_addMethod(reporting, selector, imp_implementationWithBlock(block), method_getTypeEncoding(method))
    objc_registerClassPair(reporting)
    let view = (reporting as! UIView.Type).init()
    return (view, try #require(view.value(forKey: "controller") as? UISearchController))
  }

  /// The Mac toolbar's clear button empties the field without the search bar delegate's `textDidChange`.
  @Test func searchReportsTextItsDelegateIsNotToldOf() throws {
    var reported: [String] = []
    let (view, controller) = try searchBar { reported.append($0) }
    _ = view
    controller.searchBar.text = "homework"
    controller.searchResultsUpdater?.updateSearchResults(for: controller)
    controller.searchBar.text = ""
    controller.searchResultsUpdater?.updateSearchResults(for: controller)
    #expect(reported.suffix(1) == [""])
    #expect(reported.contains("homework"))
  }

  @Test func searchHasNoCancelButton() throws {
    let (view, controller) = try searchBar { _ in }
    _ = view
    #expect(!controller.automaticallyShowsCancelButton)
    controller.searchBar.delegate?.searchBarTextDidBeginEditing?(controller.searchBar)
    #expect(!controller.searchBar.showsCancelButton)
  }
}
