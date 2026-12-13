package io.robertying.learnx

import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.app.ApplicationExitInfo
import io.robertying.learnx.ExitReporting.Exit
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.ShadowActivityManager.ApplicationExitInfoBuilder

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

@RunWith(RobolectricTestRunner::class)
class ExitReportingAtLaunchTest {
    private val context = RuntimeEnvironment.getApplication()
    private val manager = shadowOf(context.getSystemService(ActivityManager::class.java))
    private val logged = mutableListOf<Pair<String, Map<String, Any?>>>()

    private fun addExit(
        timestamp: Long,
        reason: Int = ApplicationExitInfo.REASON_LOW_MEMORY,
        importance: Int = RunningAppProcessInfo.IMPORTANCE_CACHED,
        processName: String = context.packageName,
    ) =
        manager.addApplicationExitInfo(
            ApplicationExitInfoBuilder.newBuilder()
                .setTimestamp(timestamp)
                .setReason(reason)
                .setImportance(importance)
                .setProcessName(processName)
                .build()
        )

    private fun report(): List<Pair<String, Map<String, Any?>>> {
        logged.clear()
        ExitReporting.report(context) { name, bundle ->
            logged +=
                name to
                    mapOf(
                        "reason" to bundle.getString("reason"),
                        "state" to bundle.getString("state"),
                        "count" to bundle.getLong("count"),
                    )
        }
        return logged.toList()
    }

    private fun event(reason: String, state: String) =
        "app_exit" to mapOf("reason" to reason, "state" to state, "count" to 1L)

    // Every launch reads the system's whole list again, so an exit counted at each one would
    // multiply in Analytics.
    @Test
    fun logsEachExitAtOneLaunchOnly() {
        addExit(100)
        addExit(
            200,
            ApplicationExitInfo.REASON_ANR,
            RunningAppProcessInfo.IMPORTANCE_FOREGROUND,
        )
        addExit(150, processName = "${context.packageName}:pdf")

        assertEquals(
            listOf(event("low_memory", "background"), event("anr", "foreground")),
            report(),
        )
        assertEquals(emptyList<Any>(), report())

        addExit(300, ApplicationExitInfo.REASON_CRASH_NATIVE)
        assertEquals(listOf(event("crash_native", "background")), report())
    }

    @Test
    fun logsNothingWithoutAnExit() {
        assertEquals(emptyList<Any>(), report())
    }
}
