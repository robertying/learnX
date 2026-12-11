import Testing
import UIKit

internal import ExpoModulesCore

/// What patches/expo-modules-core@58.2.1.patch changes: the app can say which scene Expo presents in when no view
/// says, and where expo-updates shows its reload screen, since on iPad every window side by side is in the foreground.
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

  @Test func asksTheAppForTheSceneOfTheReloadScreen() throws {
    let scene = try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
    let preferred = SceneGeometry.preferredScene
    defer { SceneGeometry.preferredScene = preferred }

    // The test host has one scene, which is found either way, so the test counts the asking.
    var asked = 0
    SceneGeometry.preferredScene = {
      asked += 1
      return scene
    }
    let found = SceneGeometry.foregroundActiveScene()
    #expect(asked == 1)
    #expect(found == (scene.activationState == .foregroundActive ? scene : nil))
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
