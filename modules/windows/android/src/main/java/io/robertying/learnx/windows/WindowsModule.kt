package io.robertying.learnx.windows

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Android's one window: it can't open others and is never the target of one, and it keeps the
 * link of what it shows for when Android brings the app back (`WindowLinks`).
 */
class WindowsModule : Module() {
  override fun definition() = definition(WindowLinks.shared)

  fun definition(links: WindowLinks) = ModuleDefinition {
    Name("LearnXWindows")

    // Only the Mac sends it.
    Events("onActiveChange")

    Function("supportsMultipleWindows") { false }

    Function("targetWindowId") { null as String? }

    Function("setWindowLink") { _: String, link: String? -> links.shown = link }

    Function("takeRestoredLink") { links.takeRestored() }

    AsyncFunction("setWindowTitle") { _: String, _: String -> }

    AsyncFunction("openWindow") { _: String -> }
  }
}
