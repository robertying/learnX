package io.robertying.learnx.crashlytics

import android.os.Bundle
import com.google.firebase.analytics.FirebaseAnalytics
import com.google.firebase.crashlytics.FirebaseCrashlytics
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class JSStackFrame : Record {
  @Field var symbol: String = ""
  @Field var file: String = ""
  @Field var line: Int = 0
  @Field var column: Int = 0
}

/** A JavaScript error. Its stack holds the JS frames, not the native ones that reported it. */
class JavaScriptError(message: String) : Exception(message) {
  companion object {
    /**
     * Shown as `JS.symbol(file:line:column)`. A negative line number leaves the file as it is, which keeps the
     * column, which symbolicating needs.
     */
    fun from(name: String, message: String, frames: List<JSStackFrame>) =
      JavaScriptError("$name: $message").apply {
        stackTrace = frames
          .map { StackTraceElement("JS", it.symbol, "${it.file}:${it.line}:${it.column}", -1) }
          .toTypedArray()
      }
  }
}

/**
 * An Analytics event's parameters from JS, whose numbers all come as doubles: whole ones go as longs, so Analytics
 * counts them as integers. Values of any other type are left out.
 */
internal fun analyticsParameters(parameters: Map<String, Any?>) =
  Bundle().apply {
    for ((key, value) in parameters) {
      when (value) {
        is String -> putString(key, value)
        is Number -> {
          val number = value.toDouble()
          if (number % 1.0 == 0.0) putLong(key, number.toLong()) else putDouble(key, number)
        }
        else -> {}
      }
    }
  }

class CrashlyticsModule : Module() {
  private val crashlytics
    get() = FirebaseCrashlytics.getInstance()

  /** Null before React Native has a context; tests replace it. */
  internal var analytics: () -> FirebaseAnalytics? = {
    appContext.reactContext?.let { FirebaseAnalytics.getInstance(it) }
  }

  override fun definition() = ModuleDefinition {
    Name("Crashlytics")

    Function("recordError") { name: String, message: String, frames: List<JSStackFrame> ->
      recordError(name, message, frames)
    }

    Function("log") { message: String -> log(message) }

    Function("setCustomKey") { key: String, value: String -> setCustomKey(key, value) }

    Function("logEvent") { name: String, parameters: Map<String, Any?> -> logEvent(name, parameters) }
  }

  internal fun recordError(name: String, message: String, frames: List<JSStackFrame>) {
    crashlytics.recordException(JavaScriptError.from(name, message, frames))
  }

  internal fun log(message: String) {
    crashlytics.log(message)
  }

  internal fun setCustomKey(key: String, value: String) {
    crashlytics.setCustomKey(key, value)
  }

  internal fun logEvent(name: String, parameters: Map<String, Any?>) {
    analytics()?.logEvent(name, analyticsParameters(parameters))
  }
}
