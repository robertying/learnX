package io.robertying.learnx.windows

import android.app.Application
import android.content.Context
import io.mockk.mockk
import io.mockk.verify
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class WindowsModuleTest {
  @Test
  fun definesItsFunctions() {
    // The name JS asks for the module by (`modules/windows`).
    assertEquals("LearnXWindows", WindowsModule().definition().name)
  }

  @Test
  fun followsTheActivitiesOnceTheAppStarts() {
    val application = mockk<Application>(relaxed = true)
    WindowsPackage().createApplicationLifecycleListeners(mockk<Context>()).single().onCreate(application)
    verify { application.registerActivityLifecycleCallbacks(WindowLinks.shared.callbacks) }
  }
}
