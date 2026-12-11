#if targetEnvironment(macCatalyst)
import XCTest

/// `.maestro/10-errors.yaml`: the failures the `mockFailure`, `mockSessionExpiry` and `mockLoginFails` launch
/// arguments emulate (`services/launchOptions.ts`), each after a relaunch with the mock account logged in. A search
/// that finds nothing is in `SearchUITests`.
@MainActor
final class ErrorsUITests: LearnXUITestCase {
  /// The lists keep what they had and say they're offline, and a file that isn't on the Mac can't download (one no
  /// other test opens).
  func testOffline() throws {
    try launch(["mockFailure": "offline"])
    try waitFor(text: "T_syncStatusOffline", timeout: 30)
    try open(tab: "tab-files")
    try open(card: "file-card", "MOCK_IMAGE_FILE", detail: "file-detail")
    try waitFor(id: "file-error", timeout: 30)
    try waitFor(label: "T_tryAgain").click()
    try waitFor(id: "file-error", timeout: 30)
  }

  /// A server that answers with errors: the login fails after its quick retries, and the lists say so. It tries again
  /// by itself later (`helpers/loginRetry`), so there's no Log In button.
  func testServerError() throws {
    try launch(["mockFailure": "serverError"])
    try waitFor(text: "T_syncStatusServerError", timeout: 30)
    XCTAssertFalse(element(id: "sync-status-relogin").exists, "a server error offers to log in")
  }

  /// A device the SSO server no longer trusts (its fingerprint expired): the lists say so and offer to log in again.
  func testUntrustedDevice() throws {
    try launch(["mockFailure": "untrustedDevice"])
    try waitFor(text: "T_syncStatusUntrustedDevice", timeout: 30)
    try waitFor(id: "sync-status-relogin")
  }

  /// A server that doesn't answer: the login times out (the mock server's 20 s timeout) and counts as offline, then
  /// tries again on its own (`helpers/loginRetry`'s 30 s), reconnecting meanwhile. Both waits are scaled down to a
  /// fifth (`quickTimeout`).
  func testTimeout() throws {
    try launch(["mockFailure": "quickTimeout"])
    try waitFor(text: "T_syncStatusOffline", timeout: 15)
    try waitFor(text: "T_syncStatusReconnecting", timeout: 15)
  }

  /// A password changed on the website while the app is open: the session runs out after the launch login, and the
  /// login the next request starts is turned down, so the lists say so and offer to log in again. The data the setup's
  /// login fetched is still fresh, so Refresh makes that request.
  func testPasswordChangedWhileOpen() throws {
    try launch(["mockSessionExpiry": "passwordChanged"])
    try waitFor(id: "tab-notices", timeout: 30)
    try waitFor(label: "T_refresh").click()
    try waitFor(id: "sync-status-relogin", timeout: 30)
    try waitFor(text: "T_syncStatusBadCredential")
  }

  /// A saved login the server turns down: the launch login and the next one are rejected, the third goes through.
  func testRejectedLogin() throws {
    try launch(["mockLoginFails": "2"])
    try waitFor(id: "sync-status-relogin", timeout: 30)
    try waitFor(text: "T_syncStatusBadCredential")
    // Log In opens the login page with the saved account, but not its turned-down password, and without logging in
    // with the saved account again, which would only be turned down too.
    try waitFor(id: "sync-status-relogin").click()
    try waitFor(id: "login-username")
    XCTAssertFalse(element(predicate("T_logInWithSavedAccount", "==", ["label"])).exists, "it offers the turned-down login")
    // A password typed here that's turned down too: the page stays, saying why.
    try typePassword()
    let turnedDown = try waitFor(matching: "bad credential(.|\\n)*", timeout: 30)
    XCTAssertTrue(element(id: "login-username").exists, "the login page closed")
    waitForAbsence(turnedDown, "the failure's toast")
    // Continue Offline goes back to the saved data, still offering to log in.
    try waitFor(label: "T_continueOffline").click()
    // The third login goes through: the login page and the status go away. The page starts without the turned-down
    // password again, so it's typed again.
    try waitFor(id: "sync-status-relogin").click()
    try typePassword()
    // A typed mock login starts over from the mock data, so the set-up page shows again, as after the first login.
    try waitFor(id: "setup-not-now", timeout: 30).click()
    try waitFor(id: "tab-notices", timeout: 30)
    waitForAbsence(id: "login-username")
    waitForAbsence(id: "sync-status-relogin")
  }

  /// Types the mock account's password into the login page and submits it.
  private func typePassword() throws {
    let password = try XCTUnwrap(ProcessInfo.processInfo.environment["E2E_PASSWORD"], "E2E_PASSWORD missing")
    type(password + "\n", into: try waitFor(id: "login-password"))
  }
}
#endif
