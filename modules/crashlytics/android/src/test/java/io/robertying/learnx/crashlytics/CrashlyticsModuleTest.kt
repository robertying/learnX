package io.robertying.learnx.crashlytics

import android.os.Bundle
import com.google.firebase.analytics.FirebaseAnalytics
import com.google.firebase.crashlytics.FirebaseCrashlytics
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.slot
import io.mockk.unmockkStatic
import io.mockk.verify
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

private fun frame(symbol: String, file: String, line: Int, column: Int) =
  JSStackFrame().apply {
    this.symbol = symbol
    this.file = file
    this.line = line
    this.column = column
  }

class JavaScriptErrorTest {
  @Test
  fun hasTheJsFramesAsItsStack() {
    val error = JavaScriptError.from(
      "TypeError",
      "undefined is not a function",
      listOf(frame("render", "index.bundle", 10, 4), frame("<global>", "index.bundle", 1, 0)),
    )

    assertEquals("TypeError: undefined is not a function", error.message)
    assertArrayEquals(
      arrayOf(
        StackTraceElement("JS", "render", "index.bundle:10:4", -1),
        StackTraceElement("JS", "<global>", "index.bundle:1:0", -1),
      ),
      error.stackTrace,
    )
    // The column stays with the file.
    assertEquals("JS.render(index.bundle:10:4)", error.stackTrace[0].toString())
  }
}

class CrashlyticsModuleTest {
  private val crashlytics = mockk<FirebaseCrashlytics>(relaxed = true)
  private val module = CrashlyticsModule()

  @Before
  fun mockCrashlytics() {
    mockkStatic(FirebaseCrashlytics::class)
    every { FirebaseCrashlytics.getInstance() } returns crashlytics
  }

  @After
  fun restoreCrashlytics() {
    unmockkStatic(FirebaseCrashlytics::class)
  }

  @Test
  fun definesItsFunctions() {
    // The name JS asks for the module by (`modules/crashlytics`).
    assertEquals("Crashlytics", module.definition().name)
  }

  @Test
  fun recordsJsErrors() {
    val recorded = slot<Throwable>()
    every { crashlytics.recordException(capture(recorded)) } returns Unit

    module.recordError("Error", "boom", listOf(frame("f", "index.bundle", 1, 2)))

    assertEquals("Error: boom", recorded.captured.message)
    assertEquals("index.bundle:1:2", recorded.captured.stackTrace.single().fileName)
  }

  @Test
  fun logs() {
    module.log("Opened a notice")
    verify { crashlytics.log("Opened a notice") }
  }

  @Test
  fun setsKeys() {
    module.setCustomKey("screen", "Notices")
    verify { crashlytics.setCustomKey("screen", "Notices") }
  }
}

@RunWith(RobolectricTestRunner::class)
class AnalyticsTest {
  private val analytics = mockk<FirebaseAnalytics>(relaxed = true)
  private val module = CrashlyticsModule().also { it.analytics = { analytics } }

  @Test
  fun logsEvents() {
    val sent = slot<Bundle>()
    every { analytics.logEvent("background_sync", capture(sent)) } returns Unit

    module.logEvent("background_sync", mapOf("status" to "synced", "duration_ms" to 1200.0))

    assertEquals("synced", sent.captured.getString("status"))
    assertEquals(1200L, sent.captured.get("duration_ms"))
  }

  @Test
  fun keepsFractionsAsDoubles() {
    assertEquals(0.5, analyticsParameters(mapOf("share" to 0.5)).get("share"))
  }

  @Test
  fun leavesOutOtherValues() {
    val parameters = analyticsParameters(mapOf("missing" to null, "flag" to true))
    assertFalse(parameters.containsKey("missing"))
    assertNull(parameters.get("flag"))
  }

  @Test
  fun sendsNothingWithoutAContext() {
    val module = CrashlyticsModule().also { it.analytics = { null } }
    // Nothing to send it to, and no crash.
    module.logEvent("background_sync", emptyMap())
  }
}
