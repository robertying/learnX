package io.robertying.learnx.pdf

import android.app.Activity
import android.os.SystemClock
import android.view.MotionEvent
import android.view.MotionEvent.PointerCoords
import android.view.MotionEvent.PointerProperties
import android.view.ViewConfiguration
import android.widget.FrameLayout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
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
    // Three fingers on a line, their middle at 700 / 3: 400 / 3, 100 / 3 and 500 / 3 from it, averaging 1000 / 9.
    val three = requireNotNull(fingers(listOf(100f, 200f, 400f), listOf(0f, 0f, 0f)))
    assertEquals(2000f / 9, three.spread, 0.001f)
    assertEquals(700f / 3, three.focusX, 0.001f)
  }

  @Test
  fun needsTwoFingersApart() {
    assertNull(fingers(listOf(100f), listOf(100f)))
    assertNull(fingers(listOf(100f, 100f), listOf(50f, 50f)))
  }

  /** Fingers 200 apart around (100, 300), on a view zoomed 1.5x and scrolled to (50, 150). */
  private val start = PinchStart(Fingers(200f, 100f, 300f), 1.5f, 50, 150)

  @Test
  fun zoomsByHowMuchTheFingersSpread() {
    assertEquals(3f, pinch(start, Fingers(400f, 100f, 300f), 0.5f, 10f).zoom, 0f)
    assertEquals(0.75f, pinch(start, Fingers(100f, 100f, 300f), 0.5f, 10f).zoom, 0f)
  }

  @Test
  fun keepsTheZoomWithinItsLimits() {
    assertEquals(2f, pinch(start, Fingers(400f, 100f, 300f), 0.5f, 2f).zoom, 0f)
    assertEquals(1f, pinch(start, Fingers(100f, 100f, 300f), 1f, 10f).zoom, 0f)
  }

  @Test
  fun keepsTheContentBetweenTheFingers() {
    // Content (100, 300) was between the fingers: at 3x it is at (300, 900) in the content, so the view scrolls to put
    // that at the fingers' middle.
    assertEquals(Pinched(3f, 200, 600), pinch(start, Fingers(400f, 100f, 300f), 0.5f, 10f))
    // The fingers moved too.
    assertEquals(Pinched(3f, 150, 500), pinch(start, Fingers(400f, 150f, 400f), 0.5f, 10f))
    // Back where they started.
    assertEquals(Pinched(1.5f, 50, 150), pinch(start, start.fingers, 0.5f, 10f))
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
  fun startsAPinchOnceTheFingersSpreadPastTheSlop() {
    assertFalse(startsPinch(start, Fingers(208f, 150f, 350f), 8))
    assertFalse(startsPinch(start, Fingers(192f, 100f, 300f), 8))
    assertTrue(startsPinch(start, Fingers(209f, 100f, 300f), 8))
    assertTrue(startsPinch(start, Fingers(191f, 100f, 300f), 8))
    assertFalse(startsPinch(null, Fingers(400f, 100f, 300f), 8))
  }

  @Test
  fun followsTheFingersFromTheStart() {
    val view = view()
    val pinch = Pinch(view)
    val slop = ViewConfiguration.get(activity).scaledTouchSlop
    val start = view.zoom
    // Fingers closer than ScaleGestureDetector's minimum span (27 mm, 170 pixels here), where Jetpack doesn't zoom.
    pinch.start(60f)
    pinch.moveTo(60f + slop)
    assertEquals(start, view.zoom, 0f)

    // The pinch starts, without jumping.
    pinch.moveTo(70f + slop)
    val pinched = 70f + slop
    assertEquals(start, view.zoom, 0f)

    pinch.spreadTo(pinched, 2 * pinched)
    assertEquals(2 * start, view.zoom, 0.01f)

    pinch.spreadTo(2 * pinched, 0.6f * pinched)
    assertEquals(0.6f * start, view.zoom, 0.01f)

    pinch.end(0.6f * pinched)
  }

  @Test
  fun leavesATwoFingerScrollAlone() {
    val view = view()
    val pinch = Pinch(view)
    val start = view.zoom
    pinch.start(300f)
    pinch.spreadTo(300f, 305f)
    assertEquals(start, view.zoom, 0f)
    pinch.end(305f)
  }

  private companion object {
    const val STEPS = 50
  }
}
