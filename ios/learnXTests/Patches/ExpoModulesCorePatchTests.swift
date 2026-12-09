import Testing
import UIKit

internal import ExpoModulesCore

/// What patches/expo-modules-core@58.2.1.patch changes: the app can say which scene Expo presents in when no view
/// says, since on iPad every window side by side is in the foreground.
@MainActor
@Suite(.serialized) struct ExpoModulesCorePatchTests {
  @Test func takesTheSceneTheAppPrefers() throws {
    let scene = try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
    let preferred = SceneGeometry.preferredScene
    defer { SceneGeometry.preferredScene = preferred }
    let onScreen = scene.activationState == .foregroundActive || scene.activationState == .foregroundInactive

    SceneGeometry.preferredScene = { scene }
    #expect(SceneGeometry.foregroundScene() == (onScreen ? scene : nil))
    #expect(SceneGeometry.windowScene() === scene)
  }

  @Test func findsAForegroundSceneWithNoPreference() throws {
    let preferred = SceneGeometry.preferredScene
    defer { SceneGeometry.preferredScene = preferred }
    SceneGeometry.preferredScene = { nil }
    let foreground = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .first { $0.activationState == .foregroundActive }
    if let foreground {
      #expect(SceneGeometry.foregroundScene() === foreground)
    }
  }

  @Test func theAppPrefersTheTargetWindow() {
    // Set by TargetWindowPresenting.start() at launch.
    #expect(SceneGeometry.preferredScene != nil)
  }
}
