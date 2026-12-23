package io.robertying.learnx.patches

import android.os.Looper
import android.view.Choreographer
import android.view.View
import android.view.ViewGroup
import androidx.appcompat.app.AppCompatActivity
import com.facebook.react.ReactRootView
import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.queue.MessageQueueThreadImpl
import com.facebook.react.bridge.queue.MessageQueueThreadSpec
import com.facebook.react.bridge.queue.ReactQueueConfiguration
import com.facebook.react.modules.core.ReactChoreographer
import com.facebook.react.internal.ChoreographerProvider
import com.facebook.react.uimanager.DisplayMetricsHolder
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.soloader.NativeLoaderToSoLoaderDelegate
import com.facebook.soloader.SoLoader
import com.facebook.soloader.nativeloader.NativeLoader
import com.swmansion.rnscreens.CustomSearchView
import com.swmansion.rnscreens.CustomToolbar
import com.swmansion.rnscreens.Screen
import com.swmansion.rnscreens.ScreenStack
import com.swmansion.rnscreens.ScreenStackHeaderConfig
import com.swmansion.rnscreens.ScreenStackHeaderSubview
import com.swmansion.rnscreens.SearchBarView
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.unmockkStatic
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * What patches/react-native-screens@4.31.0.patch changes in a header on Android: the left item (Search's Close) stays
 * beside the open search field, which ends where the item's content does, and a header update leaves the items that
 * didn't change in the toolbar.
 */
@RunWith(RobolectricTestRunner::class)
// React Native's C++ code doesn't run here: Robolectric makes the native methods of these packages do nothing.
@Config(instrumentedPackages = ["com.facebook.jni", "com.facebook.react.bridge", "com.facebook.react.internal.featureflags"])
class ReactNativeScreensPatchTest {
  private lateinit var context: ThemedReactContext
  private lateinit var root: ReactRootView
  private lateinit var config: ScreenStackHeaderConfig

  private val toolbar: CustomToolbar get() = config.toolbar
  private val searchView: CustomSearchView get() = checkNotNull(config.screenFragment?.searchView)

  @Before
  fun setUp() {
    SoLoader.setInTestMode()
    NativeLoader.initIfUninitialized(NativeLoaderToSoLoaderDelegate())
    // Without a React instance there is nobody to send events to.
    mockkStatic(UIManagerHelper::class)
    every { UIManagerHelper.getEventDispatcher(any<ReactContext>()) } returns null

    val controller = Robolectric.buildActivity(AppCompatActivity::class.java)
    val activity = controller.get()
    activity.setTheme(androidx.appcompat.R.style.Theme_AppCompat_Light_NoActionBar)
    controller.setup()
    DisplayMetricsHolder.initDisplayMetrics(activity)
    ReactChoreographer.initialize(object : ChoreographerProvider {
      override fun getChoreographer() = object : ChoreographerProvider.Choreographer {
        override fun postFrameCallback(callback: Choreographer.FrameCallback) =
          Choreographer.getInstance().postFrameCallback(callback)

        override fun removeFrameCallback(callback: Choreographer.FrameCallback) =
          Choreographer.getInstance().removeFrameCallback(callback)
      }
    })

    @Suppress("DEPRECATION")
    val reactContext = BridgeReactContext(activity)
    reactContext.initializeMessageQueueThreads(
      mockk<ReactQueueConfiguration>(relaxed = true) {
        every { getUIQueueThread() } returns
          MessageQueueThreadImpl.create(MessageQueueThreadSpec.mainThreadSpec()) { throw it }
      },
    )
    reactContext.onHostResume(activity)
    context = ThemedReactContext(reactContext, activity, null, 1)
    root = ReactRootView(activity)
    config = ScreenStackHeaderConfig(context)
  }

  @After
  fun tearDown() {
    unmockkStatic(UIManagerHelper::class)
  }

  /** An item as React Native lays one out: a size of its own, and its content placed in it. */
  private fun item(type: ScreenStackHeaderSubview.Type, content: View = View(context), width: Int = 48) =
    ScreenStackHeaderSubview(context).also {
      it.type = type
      it.addView(content)
      it.measure(exactly(width), exactly(40))
      content.layout(0, 0, width, 40)
    }

  private fun exactly(size: Int) = View.MeasureSpec.makeMeasureSpec(size, View.MeasureSpec.EXACTLY)

  /** Shows a screen with a header of these items. */
  private fun showHeader(vararg items: ScreenStackHeaderSubview) {
    items.forEachIndexed { index, item -> config.addConfigSubview(item, index) }
    val screen = Screen(context).also {
      it.id = 3
      it.addView(config)
      it.setActivityState(Screen.ActivityState.ON_TOP)
    }
    val stack = ScreenStack(context).also { it.id = 2 }
    stack.addScreen(screen, 0)
    root.addView(stack)
    (context.currentActivity as AppCompatActivity).setContentView(root)
    layOut()
  }

  private fun layOut() {
    shadowOf(Looper.getMainLooper()).idle()
    root.measure(exactly(400), exactly(800))
    root.layout(0, 0, 400, 800)
    val stack = root.getChildAt(0)
    stack.measure(exactly(400), exactly(800))
    stack.layout(0, 0, 400, 800)
    shadowOf(Looper.getMainLooper()).idle()
  }

  private fun itemsInToolbar() =
    (0 until toolbar.childCount).map { toolbar.getChildAt(it) }.filterIsInstance<ScreenStackHeaderSubview>()

  @Test
  fun theLeftItemStaysBesideTheOpenSearchField() {
    val close = item(ScreenStackHeaderSubview.Type.LEFT)
    val filter = item(ScreenStackHeaderSubview.Type.RIGHT)
    showHeader(close, filter, item(ScreenStackHeaderSubview.Type.SEARCH_BAR, SearchBarView(context)))
    assertEquals(Integer.MAX_VALUE, searchView.maxWidth)

    searchView.isIconified = false
    layOut()
    assertEquals(View.VISIBLE, close.visibility)
    assertEquals(View.GONE, filter.visibility)
    // The field has the toolbar's width past the item's content.
    assertEquals(400 - (close.left + 48) - toolbar.paddingEnd, searchView.maxWidth)
    assertTrue(searchView.width in 1..searchView.maxWidth)

    // A header update with the field open, as coming back from a pushed screen makes one.
    config.onUpdate()
    assertEquals(View.VISIBLE, close.visibility)
    assertEquals(View.GONE, filter.visibility)

    searchView.isIconified = true
    layOut()
    assertEquals(View.VISIBLE, filter.visibility)
    assertEquals(Integer.MAX_VALUE, searchView.maxWidth)
  }

  @Test
  fun theOpenFieldIsFittedAgainWhenTheHeaderLaysOut() {
    val content = View(context)
    val close = item(ScreenStackHeaderSubview.Type.LEFT, content)
    showHeader(close, item(ScreenStackHeaderSubview.Type.SEARCH_BAR, SearchBarView(context)))
    searchView.isIconified = false
    layOut()
    val room = searchView.maxWidth

    content.layout(0, 0, 80, 40)
    root.viewTreeObserver.dispatchOnGlobalLayout()
    assertEquals(room - 32, searchView.maxWidth)
  }

  @Test
  fun aHeaderOutOfTheWindowNoLongerFitsItsField() {
    val content = View(context)
    val close = item(ScreenStackHeaderSubview.Type.LEFT, content)
    showHeader(close, item(ScreenStackHeaderSubview.Type.SEARCH_BAR, SearchBarView(context)))
    searchView.isIconified = false
    layOut()
    val room = searchView.maxWidth

    (toolbar.parent as ViewGroup).removeView(toolbar)
    content.layout(0, 0, 80, 40)
    root.viewTreeObserver.dispatchOnGlobalLayout()
    assertEquals(room, searchView.maxWidth)
  }

  /** Counts how often a view leaves the window. */
  private class Detaches(view: View) : View.OnAttachStateChangeListener {
    var count = 0

    init {
      view.addOnAttachStateChangeListener(this)
    }

    override fun onViewAttachedToWindow(v: View) = Unit

    override fun onViewDetachedFromWindow(v: View) {
      count++
    }
  }

  @Test
  fun aHeaderUpdateLeavesTheSameItemsInTheToolbar() {
    val left = item(ScreenStackHeaderSubview.Type.LEFT)
    val right = item(ScreenStackHeaderSubview.Type.RIGHT)
    showHeader(left, right)
    val detaches = listOf(left, right).map { Detaches(it) }

    config.setTitle("Notices")
    config.onUpdate()
    assertEquals(listOf(left, right), itemsInToolbar())
    assertEquals(listOf(0, 0), detaches.map { it.count })
  }

  @Test
  fun aHeaderUpdateReplacesItemsThatChanged() {
    val left = item(ScreenStackHeaderSubview.Type.LEFT)
    val right = item(ScreenStackHeaderSubview.Type.RIGHT)
    showHeader(left, right)

    val added = item(ScreenStackHeaderSubview.Type.RIGHT)
    config.addConfigSubview(added, 1)
    config.onUpdate()
    assertEquals(listOf(left, added, right), itemsInToolbar())

    config.removeConfigSubview(0)
    config.onUpdate()
    assertEquals(listOf(added, right), itemsInToolbar())
  }
}
