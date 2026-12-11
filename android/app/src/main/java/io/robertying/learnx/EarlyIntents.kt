package io.robertying.learnx

import android.app.Activity
import android.content.Intent

/**
 * Keeps an intent that reaches the activity as it starts. When a link or a shared file (a widget
 * row, the launcher's shortcut, another app's share) brings back the task of an app Android ended
 * in the background, Android starts the activity again with the intent the task first started
 * with, and hands it the new one in `onNewIntent` before it first resumes. React Native passes an
 * intent on to JS as an event, which nothing hears yet, so the link was lost, and the app opened
 * what it showed before instead (`modules/windows`' `WindowLinks`). Made the activity's own, the
 * intent is what launched the app: `Linking.getInitialURL()` and `modules/share` read it once JS
 * runs.
 */
class EarlyIntents {
    private var resumed = false

    /** The activity resumed: from here JS hears of new intents as they come. */
    fun onResume() {
        resumed = true
    }

    fun onNewIntent(activity: Activity, intent: Intent) {
        if (!resumed) {
            activity.intent = intent
        }
    }
}
