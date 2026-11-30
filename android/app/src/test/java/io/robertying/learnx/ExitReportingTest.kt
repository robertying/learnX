package io.robertying.learnx

import android.app.ActivityManager.RunningAppProcessInfo
import android.app.ApplicationExitInfo
import io.robertying.learnx.ExitReporting.Exit
import org.junit.Assert.assertEquals
import org.junit.Test

class ExitReportingTest {
    private val app = "io.robertying.learnx"

    private fun exit(
        timestamp: Long,
        reason: Int = ApplicationExitInfo.REASON_LOW_MEMORY,
        importance: Int = RunningAppProcessInfo.IMPORTANCE_CACHED,
        processName: String = app,
    ) = Exit(timestamp, reason, importance, processName)

    @Test
    fun namesTheReasons() {
        assertEquals("low_memory", ExitReporting.reasonName(ApplicationExitInfo.REASON_LOW_MEMORY))
        assertEquals("signaled", ExitReporting.reasonName(ApplicationExitInfo.REASON_SIGNALED))
        assertEquals("anr", ExitReporting.reasonName(ApplicationExitInfo.REASON_ANR))
        assertEquals(
            "user_requested",
            ExitReporting.reasonName(ApplicationExitInfo.REASON_USER_REQUESTED),
        )
        assertEquals("other", ExitReporting.reasonName(ApplicationExitInfo.REASON_OTHER))
        assertEquals("other", ExitReporting.reasonName(ApplicationExitInfo.REASON_UNKNOWN))
        assertEquals("other", ExitReporting.reasonName(999))
    }

    @Test
    fun givesEveryKnownReasonItsOwnName() {
        val reasons =
            listOf(
                ApplicationExitInfo.REASON_EXIT_SELF,
                ApplicationExitInfo.REASON_SIGNALED,
                ApplicationExitInfo.REASON_LOW_MEMORY,
                ApplicationExitInfo.REASON_CRASH,
                ApplicationExitInfo.REASON_CRASH_NATIVE,
                ApplicationExitInfo.REASON_ANR,
                ApplicationExitInfo.REASON_INITIALIZATION_FAILURE,
                ApplicationExitInfo.REASON_PERMISSION_CHANGE,
                ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE,
                ApplicationExitInfo.REASON_USER_REQUESTED,
                ApplicationExitInfo.REASON_USER_STOPPED,
                ApplicationExitInfo.REASON_DEPENDENCY_DIED,
                ApplicationExitInfo.REASON_FREEZER,
                ApplicationExitInfo.REASON_PACKAGE_STATE_CHANGE,
                ApplicationExitInfo.REASON_PACKAGE_UPDATED,
            )
        val names = reasons.map(ExitReporting::reasonName)
        assertEquals(reasons.size, names.toSet().size)
        assertEquals(false, names.contains("other"))
    }

    @Test
    fun saysWhetherTheAppWasInFront() {
        assertEquals(
            "foreground",
            ExitReporting.stateName(RunningAppProcessInfo.IMPORTANCE_FOREGROUND),
        )
        assertEquals(
            "foreground",
            ExitReporting.stateName(RunningAppProcessInfo.IMPORTANCE_VISIBLE),
        )
        assertEquals(
            "background",
            ExitReporting.stateName(RunningAppProcessInfo.IMPORTANCE_SERVICE),
        )
        assertEquals(
            "background",
            ExitReporting.stateName(RunningAppProcessInfo.IMPORTANCE_CACHED),
        )
    }

    @Test
    fun keepsOnlyTheAppsOwnExitsSinceTheLastReport() {
        val exits =
            listOf(
                exit(300),
                exit(100),
                exit(200),
                exit(250, processName = "$app:pdf"),
            )
        assertEquals(
            listOf(exit(200), exit(300)),
            ExitReporting.newExits(exits, lastReported = 100, processName = app),
        )
    }

    @Test
    fun reportsNothingNewAfterEverythingWasReported() {
        assertEquals(
            emptyList<Exit>(),
            ExitReporting.newExits(listOf(exit(100)), lastReported = 100, processName = app),
        )
    }

    @Test
    fun describesAnExit() {
        assertEquals(
            mapOf("reason" to "low_memory", "state" to "background"),
            ExitReporting.parameters(exit(100)),
        )
    }
}
