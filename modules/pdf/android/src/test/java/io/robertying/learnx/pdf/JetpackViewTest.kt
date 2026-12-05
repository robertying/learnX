package io.robertying.learnx.pdf

import android.app.Activity
import android.os.SystemClock
import android.view.MotionEvent
import android.view.MotionEvent.PointerCoords
import android.view.MotionEvent.PointerProperties
import android.widget.FrameLayout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class JetpackViewTest {
  @Test
  fun measuresTwoFingersByTheDistanceBetweenThem() {
    assertEquals(Fingers(500f, 350f, 400f), fingers(listOf(200f, 500f), listOf(200f, 600f)))
  }

  @Test
  fun measuresMoreFingersAsAndroidDoes() {
    // Three fingers on a line: average distance from the middle 200 / 3, doubled.
    val three = requireNotNull(fingers(listOf(100f, 200f, 400f), listOf(0f, 0f, 0f)))
    assertEquals(400f / 3, three.spread, 0.001f)
    assertEquals(700f / 3, three.focusX, 0.001f)
  }

  @Test
  fun needsTwoFingersApart() {
    assertNull(fingers(listOf(100f), listOf(100f)))
    assertNull(fingers(listOf(100f, 100f), listOf(50f, 50f)))
  }

  @Test
  fun zoomsByHowMuchTheFingersSpread() {
    assertEquals(3f, pinchedZoom(1.5f, 2f, 0.5f, 10f), 0f)
    assertEquals(0.75f, pinchedZoom(1.5f, 0.5f, 0.5f, 10f), 0f)
  }

  @Test
  fun keepsTheZoomWithinItsLimits() {
    assertEquals(10f, pinchedZoom(8f, 2f, 0.5f, 10f), 0f)
    assertEquals(0.5f, pinchedZoom(0.8f, 0.5f, 0.5f, 10f), 0f)
  }

  @Test
  fun keepsTheContentUnderThePivot() {
    // Content x 150 is at view x 100 when zoomed 1x and scrolled 50; zoomed 2x it is at 300 - 50 = 250 until the view
    // scrolls 150 more.
    assertEquals(150, scrollForZoom(1f, 2f, 100f, 50))
    // Zooming back out returns it.
    assertEquals(-150, scrollForZoom(2f, 1f, 100f, 200))
    // The content at the view's edge stays there.
    assertEquals(0, scrollForZoom(1f, 3f, 0f, 0))
  }

  private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()

  /** A pinch that moves two fingers apart, or together, along a line through the view's middle, one event at a time. */
  private class Pinch(private val view: JetpackView) {
    private val down = SystemClock.uptimeMillis()
    private var time = down
    private val centerX = 400f
    private val centerY = 600f

    private fun send(action: Int, pointers: Int, spread: Float) {
      val properties =
        Array(pointers) { id ->
          PointerProperties().apply {
            this.id = id
            toolType = MotionEvent.TOOL_TYPE_FINGER
          }
        }
      val coords =
        Array(pointers) { id ->
          PointerCoords().apply {
            x = centerX + (if (id == 0) -spread else spread) / 2
            y = centerY
            pressure = 1f
            size = 1f
          }
        }
      time += 16
      val event = MotionEvent.obtain(down, time, action, pointers, properties, coords, 0, 0, 1f, 1f, 0, 0, 0, 0)
      view.onTouchEvent(event)
      event.recycle()
    }

    fun start(spread: Float) {
      send(MotionEvent.ACTION_DOWN, 1, spread)
      send(MotionEvent.ACTION_POINTER_DOWN or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), 2, spread)
    }

    fun moveTo(spread: Float) = send(MotionEvent.ACTION_MOVE, 2, spread)

    /** Moves the fingers to [to] apart in small steps, as a hand does. */
    fun spreadTo(from: Float, to: Float) {
      for (i in 1..STEPS) {
        moveTo(from + (to - from) * i / STEPS)
      }
    }

    fun end(spread: Float) {
      send(MotionEvent.ACTION_POINTER_UP or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), 2, spread)
      send(MotionEvent.ACTION_UP, 1, spread)
    }
  }

  private fun view() =
    JetpackView(activity).also {
      FrameLayout(activity).apply {
        activity.setContentView(this)
        addView(it, FrameLayout.LayoutParams(800, 1200))
      }
    }

  @Test
  fun followsTheFingers() {
    val view = view()
    val pinch = Pinch(view)
    val start = view.zoom
    // Fingers closer than ScaleGestureDetector's minimum span (27 mm) don't scale. Moving in small steps, as a hand
    // does, the pinch is only recognized some way in.
    pinch.start(250f)
    pinch.spreadTo(250f, 500f)
    assertNotEquals(start, view.zoom)
    assertEquals(2 * start, view.zoom, 0.01f)

    pinch.spreadTo(500f, 250f)
    assertEquals(start, view.zoom, 0.01f)

    pinch.end(250f)
  }

  private companion object {
    const val STEPS = 50
  }
}
