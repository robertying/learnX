package io.robertying.learnx

import android.app.Activity
import android.content.Intent
import android.net.Uri
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class EarlyIntentsTest {
    private val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    private val link = Intent(Intent.ACTION_VIEW, Uri.parse("learnx://assignment/1"))
    private val activity = Robolectric.buildActivity(Activity::class.java, launcher).get()
    private val earlyIntents = EarlyIntents()

    @Test
    fun makesAnIntentThatComesBeforeTheFirstResumeTheActivitysOwn() {
        earlyIntents.onNewIntent(activity, link)

        assertEquals(link.data, activity.intent.data)
    }

    @Test
    fun leavesTheActivitysIntentOnceItResumed() {
        earlyIntents.onResume()

        earlyIntents.onNewIntent(activity, link)

        assertNull(activity.intent.data)
    }
}
