package io.robertying.learnx.windows

import android.app.Activity
import android.os.Bundle
import com.facebook.react.ReactActivity
import io.mockk.mockk
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class WindowLinksTest {
  private val reactActivity = mockk<ReactActivity>()
  private val otherActivity = mockk<Activity>()

  @Test
  fun bringsBackWhatTheWindowShowedOnce() {
    val before = WindowLinks()
    before.shown = "learnx://assignment/a1"
    val state = Bundle()
    before.callbacks.onActivitySaveInstanceState(reactActivity, state)

    // A new process, as after Android ended the app.
    val after = WindowLinks()
    after.callbacks.onActivityPreCreated(reactActivity, state)
    assertEquals("learnx://assignment/a1", after.takeRestored())
    assertNull(after.takeRestored())
  }

  @Test
  fun bringsBackNothingWithoutSavedState() {
    val links = WindowLinks()
    links.callbacks.onActivityPreCreated(reactActivity, null)
    assertNull(links.takeRestored())
  }

  @Test
  fun savesNothingBeforeTheWindowShowsAnything() {
    val state = Bundle()
    WindowLinks().callbacks.onActivitySaveInstanceState(reactActivity, state)
    assertFalse(state.containsKey(WindowLinks.KEY))
  }

  @Test
  fun leavesOtherActivitiesAlone() {
    val links = WindowLinks()
    links.shown = "learnx://notice/n1"
    val state = Bundle()
    links.callbacks.onActivitySaveInstanceState(otherActivity, state)
    assertFalse(state.containsKey(WindowLinks.KEY))

    val saved = Bundle().apply { putString(WindowLinks.KEY, "learnx://notice/n1") }
    links.callbacks.onActivityPreCreated(otherActivity, saved)
    assertNull(links.takeRestored())
  }

  @Test
  fun ignoresTheRestOfTheLifecycle() {
    val links = WindowLinks()
    links.shown = "learnx://notice/n1"
    with(links.callbacks) {
      onActivityCreated(reactActivity, null)
      onActivityStarted(reactActivity)
      onActivityResumed(reactActivity)
      onActivityPaused(reactActivity)
      onActivityStopped(reactActivity)
      onActivityDestroyed(reactActivity)
    }
    assertEquals("learnx://notice/n1", links.shown)
    assertNull(links.takeRestored())
  }
}
