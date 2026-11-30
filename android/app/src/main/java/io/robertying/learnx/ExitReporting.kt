package io.robertying.learnx

import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.os.Bundle

/**
 * Sends how the app's earlier runs ended (ApplicationExitInfo) to Firebase Analytics at launch.
 * Crashlytics only sees crashes: when the system ends the app for memory, nothing in the app
 * runs, and the system only says so the next time the app starts.
 */
object ExitReporting {
    /** One event per ended run, named as on iOS (ios/learnX/ExitMetrics.swift). */
    const val EVENT = "app_exit"

    /** How many of the latest exits are asked for; the system keeps about this many. */
    private const val MAX_EXITS = 16

    private const val PREFERENCES = "exit_reporting"
    private const val LAST_REPORTED = "lastReported"

    /** What is read of an ApplicationExitInfo. */
    data class Exit(
        val timestamp: Long,
        val reason: Int,
        val importance: Int,
        val processName: String,
    )

    fun reasonName(reason: Int): String =
        when (reason) {
            ApplicationExitInfo.REASON_EXIT_SELF -> "exit_self"
            ApplicationExitInfo.REASON_SIGNALED -> "signaled"
            ApplicationExitInfo.REASON_LOW_MEMORY -> "low_memory"
            ApplicationExitInfo.REASON_CRASH -> "crash"
            ApplicationExitInfo.REASON_CRASH_NATIVE -> "crash_native"
            ApplicationExitInfo.REASON_ANR -> "anr"
            ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> "initialization_failure"
            ApplicationExitInfo.REASON_PERMISSION_CHANGE -> "permission_change"
            ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "excessive_resource_usage"
            ApplicationExitInfo.REASON_USER_REQUESTED -> "user_requested"
            ApplicationExitInfo.REASON_USER_STOPPED -> "user_stopped"
            ApplicationExitInfo.REASON_DEPENDENCY_DIED -> "dependency_died"
            ApplicationExitInfo.REASON_FREEZER -> "freezer"
            ApplicationExitInfo.REASON_PACKAGE_STATE_CHANGE -> "package_state_change"
            ApplicationExitInfo.REASON_PACKAGE_UPDATED -> "package_updated"
            // REASON_OTHER, REASON_UNKNOWN and any reason a later Android adds.
            else -> "other"
        }

    /** Whether the app was in front of the user or behind when it ended. */
    fun stateName(importance: Int): String =
        if (importance <= RunningAppProcessInfo.IMPORTANCE_VISIBLE) "foreground" else "background"

    /**
     * The exits of the app's own process after [lastReported], oldest first. The PDF viewer's
     * isolated process ends whenever a document closes, which says nothing about the app.
     */
    fun newExits(exits: List<Exit>, lastReported: Long, processName: String): List<Exit> =
        exits
            .filter { it.processName == processName && it.timestamp > lastReported }
            .sortedBy { it.timestamp }

    /** The event's parameters for an exit. */
    fun parameters(exit: Exit): Map<String, String> =
        mapOf("reason" to reasonName(exit.reason), "state" to stateName(exit.importance))

    /**
     * Logs each exit since the last report with [log] and remembers the newest. Android 11 and
     * later keep the exits; earlier versions report nothing.
     */
    fun report(context: Context, log: (String, Bundle) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            return
        }
        val manager = context.getSystemService(ActivityManager::class.java)
        val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
        val exits =
            newExits(
                manager.getHistoricalProcessExitReasons(context.packageName, 0, MAX_EXITS).map {
                    Exit(it.timestamp, it.reason, it.importance, it.processName)
                },
                preferences.getLong(LAST_REPORTED, 0),
                context.packageName,
            )
        for (exit in exits) {
            log(
                EVENT,
                Bundle().apply {
                    parameters(exit).forEach { (key, value) -> putString(key, value) }
                    putLong("count", 1)
                },
            )
        }
        exits.lastOrNull()?.let {
            preferences.edit().putLong(LAST_REPORTED, it.timestamp).apply()
        }
    }
}
