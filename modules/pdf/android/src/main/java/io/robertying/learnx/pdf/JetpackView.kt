package io.robertying.learnx.pdf

import android.annotation.SuppressLint
import android.content.Context
import android.view.MotionEvent
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt
import androidx.pdf.view.PdfView as JetpackPdfView

/**
 * Jetpack's `PdfView`, with a two-finger pinch that holds the page under the fingers: the spot between them when they
 * touched down stays between them, and spreading them to twice as far apart zooms in twice as much.
 *
 * Jetpack's viewer zooms by how many pixels the fingers moved instead (moving them apart by the screen's longer side
 * doubles the zoom), only while they are more than about 3 cm apart, and moves the page by whole pixels each step, so
 * the page lags the fingers and drifts from them: on a phone, spreading them from 2 to 4 cm apart zooms in about 1.3
 * times. Here its own gesture handling still decides what a gesture is and runs as before; once it zooms for a pinch,
 * the zoom and position are set after every move from where the fingers touched down, until they lift. As with iOS's
 * pinch, the page catches up at once with what the fingers moved before the pinch was recognized. Double-tap-and-drag
 * zoom is left as Jetpack has it, since there the fingers don't hold the page.
 */
@SuppressLint("ViewConstructor")
class JetpackView(context: Context) : JetpackPdfView(context) {
  /** The fingers on the view when the pinch, or its last change of fingers, started, and the zoom then. */
  private var start: PinchStart? = null

  /** Whether Jetpack has taken the fingers' gesture for a pinch: it may be scrolling with two fingers instead. */
  private var pinching = false

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent?): Boolean {
    event?.let(::touching)
    val before = zoom
    val handled = super.onTouchEvent(event)
    event?.let { touched(it, before) }
    return handled
  }

  /** Before Jetpack handles [event]. */
  private fun touching(event: MotionEvent) {
    when (event.actionMasked) {
      // Another finger counts from where it lands; a lifted one no longer counts.
      MotionEvent.ACTION_POINTER_DOWN,
      MotionEvent.ACTION_POINTER_UP -> start = fingers(event)?.let { PinchStart(it, zoom, scrollX, scrollY) }
      MotionEvent.ACTION_DOWN,
      MotionEvent.ACTION_UP,
      MotionEvent.ACTION_CANCEL -> {
        start = null
        pinching = false
      }
    }
  }

  /** After Jetpack handled [event], having been at the zoom [before]. */
  private fun touched(event: MotionEvent, before: Float) {
    val start = start
    val fingers = fingers(event)
    if (event.actionMasked != MotionEvent.ACTION_MOVE || start == null || fingers == null) {
      return
    }
    pinching = pinching || zoom != before
    if (pinching) {
      val pinched = pinch(start, fingers, minZoom, maxZoom)
      zoom = pinched.zoom
      scrollTo(pinched.scrollX, pinched.scrollY)
    }
  }
}

/** Where the fingers still down in [event] are, or null for fewer than two or with no spread. */
private fun fingers(event: MotionEvent): Fingers? {
  val lifted = if (event.actionMasked == MotionEvent.ACTION_POINTER_UP) event.actionIndex else -1
  val down = (0 until event.pointerCount).filter { it != lifted }
  return fingers(down.map(event::getX), down.map(event::getY))
}

/** The fingers on the view: how far apart they are and the point between them, in the view's pixels. */
internal data class Fingers(val spread: Float, val focusX: Float, val focusY: Float)

/** Where a pinch started: the fingers, and the view's zoom and scroll position then. */
internal data class PinchStart(val fingers: Fingers, val zoom: Float, val scrollX: Int, val scrollY: Int)

/** A view's zoom and scroll position. */
internal data class Pinched(val zoom: Float, val scrollX: Int, val scrollY: Int)

/**
 * Fingers at [xs] and [ys], measured as Android's `ScaleGestureDetector` does: the spread is twice the fingers' average
 * distance from their middle along each axis, combined, which for two fingers is the distance between them. Null for
 * fewer than two, or all at one point.
 */
internal fun fingers(xs: List<Float>, ys: List<Float>): Fingers? {
  if (xs.size < 2) {
    return null
  }
  val focusX = xs.average().toFloat()
  val focusY = ys.average().toFloat()
  val spreadX = 2 * xs.map { abs(it - focusX) }.average()
  val spreadY = 2 * ys.map { abs(it - focusY) }.average()
  val spread = hypot(spreadX, spreadY).toFloat()
  return if (spread > 0) Fingers(spread, focusX, focusY) else null
}

/**
 * The zoom and scroll position for [fingers] in a pinch that started at [start]: zoomed by how much the fingers spread
 * since, within the limits, with the content that was between them then between them now. Jetpack's view draws content
 * at `content * zoom - scroll`.
 */
internal fun pinch(start: PinchStart, fingers: Fingers, minZoom: Float, maxZoom: Float): Pinched {
  val from = start.fingers
  val zoom = (start.zoom * fingers.spread / from.spread).coerceIn(minZoom, maxZoom)
  val contentX = (from.focusX + start.scrollX) / start.zoom
  val contentY = (from.focusY + start.scrollY) / start.zoom
  return Pinched(zoom, (contentX * zoom - fingers.focusX).roundToInt(), (contentY * zoom - fingers.focusY).roundToInt())
}
