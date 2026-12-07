package io.robertying.learnx.windows

import android.app.Activity
import android.app.Application
import android.os.Bundle
import com.facebook.react.ReactActivity

/**
 * The learnx:// link of what the app's one window shows, kept in the activity's saved state, so
 * that the window opens there again when Android brings the task back after ending the app in the
 * background. Android keeps that state only for a task it restores: none after the user swiped
 * the app away, or at the first launch.
 *
 * `MainActivity` hands React Native no saved state (react-native-screens can't restore its
 * fragments), so the state is read before the activity's `onCreate`.
 */
class WindowLinks {
  /** What the window shows now. */
  @Volatile var shown: String? = null

  /** What it showed when Android ended the app, until JS takes it. */
  @Volatile private var restored: String? = null

  fun save(outState: Bundle) {
    shown?.let { outState.putString(KEY, it) }
  }

  fun restore(savedInstanceState: Bundle?) {
    restored = savedInstanceState?.getString(KEY)
  }

  /** The restored link, once. */
  fun takeRestored(): String? = restored.also { restored = null }

  /** Saves and restores the link with React Native's activity. */
  val callbacks =
    object : Application.ActivityLifecycleCallbacks {
      // Before `onCreate`, with the saved state Android hands the activity.
      override fun onActivityPreCreated(activity: Activity, savedInstanceState: Bundle?) {
        if (activity is ReactActivity) {
          restore(savedInstanceState)
        }
      }

      override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {
        if (activity is ReactActivity) {
          save(outState)
        }
      }

      override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}

      override fun onActivityStarted(activity: Activity) {}

      override fun onActivityResumed(activity: Activity) {}

      override fun onActivityPaused(activity: Activity) {}

      override fun onActivityStopped(activity: Activity) {}

      override fun onActivityDestroyed(activity: Activity) {}
    }

  companion object {
    const val KEY = "learnx.windowLink"

    /** The app's one set of links. */
    val shared = WindowLinks()
  }
}
