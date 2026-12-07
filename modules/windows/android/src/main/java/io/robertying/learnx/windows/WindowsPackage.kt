package io.robertying.learnx.windows

import android.app.Application
import android.content.Context
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package

/** Follows the app's activities from the start, before any JS runs (`WindowLinks`). */
class WindowsPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(
      object : ApplicationLifecycleListener {
        override fun onCreate(application: Application) {
          application.registerActivityLifecycleCallbacks(WindowLinks.shared.callbacks)
        }
      },
    )
}
