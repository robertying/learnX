package io.robertying.learnx.perf

import android.app.Activity
import io.mockk.mockk
import io.mockk.verify
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class PerfModuleTest {
  @Test
  fun definesItsFunctions() {
    // The name JS asks for the module by (`modules/perf`).
    assertEquals("LearnXPerf", PerfModule().definition().name)
  }

  @Test
  fun reportsTheActivityFullyDrawn() {
    val activity = mockk<Activity>(relaxed = true)
    reportFullyDrawn(activity)
    verify(exactly = 1) { activity.reportFullyDrawn() }
  }

  @Test
  fun doesNothingWithoutAnActivity() {
    reportFullyDrawn(null)
  }
}
