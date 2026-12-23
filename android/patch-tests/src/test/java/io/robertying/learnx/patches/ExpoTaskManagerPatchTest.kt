package io.robertying.learnx.patches

import android.content.Context
import android.os.Looper
import expo.modules.apploader.AppLoaderProvider
import expo.modules.apploader.HeadlessAppLoader
import expo.modules.core.interfaces.Consumer
import expo.modules.interfaces.taskManager.TaskExecutionCallback
import expo.modules.interfaces.taskManager.TaskInterface
import expo.modules.taskmanager.TaskService
import io.mockk.every
import io.mockk.mockk
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import java.time.Duration

/**
 * What patches/expo-task-manager@58.0.16.patch changes on Android: an event whose JavaScript doesn't take it in time
 * fails without destroying the headless app, whose bundle may still be loading (a background process the system
 * froze); destroying a React instance while its bundle runs crashed the app. An event that ran still ends with the
 * headless app destroyed.
 */
@RunWith(RobolectricTestRunner::class)
class ExpoTaskManagerPatchTest {
  /** Loads the app at once (or fails to) and counts the apps it was asked to destroy. */
  class FakeAppLoader : HeadlessAppLoader {
    val invalidated = mutableListOf<String?>()
    var loads = true

    override fun loadApp(
      context: Context,
      params: HeadlessAppLoader.Params?,
      alreadyRunning: Runnable?,
      callback: Consumer<Boolean>?,
    ) {
      callback?.apply(loads)
    }

    override fun invalidateApp(appScopeKey: String?): Boolean {
      invalidated.add(appScopeKey)
      return true
    }

    override fun isRunning(appScopeKey: String?) = true
  }

  private val loader = FakeAppLoader()
  private val context = RuntimeEnvironment.getApplication()

  @Before
  fun useFakeLoader() {
    val loaders = AppLoaderProvider::class.java.getDeclaredField("loaders").apply { isAccessible = true }
    @Suppress("UNCHECKED_CAST")
    (loaders.get(null) as MutableMap<String, HeadlessAppLoader>)["react-native-headless"] = loader
  }

  /** Runs a task event for an app no task manager registered for, as a background task's first event does. */
  private fun executeTask(service: TaskService, appScopeKey: String): Pair<String, MutableList<Map<String, Any>>> {
    val task = mockk<TaskInterface>(relaxed = true)
    every { task.name } returns "sync"
    every { task.appScopeKey } returns appScopeKey
    every { task.appUrl } returns "learnx://"
    val responses = mutableListOf<Map<String, Any>>()
    service.executeTask(task, null, null, TaskExecutionCallback { responses.add(it) })

    val states = TaskService::class.java.getDeclaredField("sEventStates").apply { isAccessible = true }
    @Suppress("UNCHECKED_CAST")
    val eventId = (states.get(null) as Map<String, Any>).entries
      .single { it.value.javaClass.getDeclaredField("appScopeKey").apply { isAccessible = true }.get(it.value) == appScopeKey }
      .key
    return eventId to responses
  }

  private fun idleFor(duration: Duration) = shadowOf(Looper.getMainLooper()).idleFor(duration)

  @Test
  fun undeliveredEventKeepsTheApp() {
    val service = TaskService(context)
    val (eventId, responses) = executeTask(service, "undelivered")

    TaskService::class.java.getDeclaredMethod("startDeliveryTimeout", String::class.java)
      .apply { isAccessible = true }
      .invoke(service, eventId)
    idleFor(Duration.ofMinutes(3))

    @Suppress("UNCHECKED_CAST")
    val error = responses.single()["error"] as Map<String, Any>
    assertEquals("ERR_TASK_NOT_DELIVERED", error["code"])
    assertEquals(emptyList<String?>(), loader.invalidated)
  }

  @Test
  fun finishedEventDestroysTheApp() {
    val service = TaskService(context)
    val (eventId, responses) = executeTask(service, "finished")

    service.notifyTaskFinished("sync", "finished", mapOf("eventId" to eventId))
    idleFor(Duration.ofSeconds(3))

    assertEquals(1, responses.size)
    assertEquals(listOf<String?>("finished"), loader.invalidated)
  }

  /** Only an event JavaScript doesn't take in time keeps the app: one that failed to load is still cleaned up. */
  @Test
  fun anAppThatDoesNotLoadIsDestroyed() {
    loader.loads = false
    val task = mockk<TaskInterface>(relaxed = true)
    every { task.name } returns "sync"
    every { task.appScopeKey } returns "unloaded"
    every { task.appUrl } returns "learnx://"
    val responses = mutableListOf<Map<String, Any>>()
    TaskService(context).executeTask(task, null, null, TaskExecutionCallback { responses.add(it) })
    idleFor(Duration.ofSeconds(3))

    @Suppress("UNCHECKED_CAST")
    val error = responses.single()["error"] as Map<String, Any>
    assertEquals("ERR_TASK_NOT_DELIVERED", error["code"])
    assertEquals(listOf<String?>("unloaded"), loader.invalidated)
  }
}
