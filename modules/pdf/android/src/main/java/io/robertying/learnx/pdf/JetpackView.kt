package io.robertying.learnx.pdf

import android.annotation.SuppressLint
import android.content.Context
import android.view.MotionEvent
import android.view.ViewConfiguration
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt
import androidx.pdf.view.PdfView as JetpackPdfView

/**
 * Jetpack's `PdfView`, with a two-finger pinch that holds the page under the fingers: the spot between them stays
 * between them, and spreading them to twice as far apart zooms in twice as much.
 *
 * Jetpack's viewer zooms by how many pixels the fingers moved instead (moving them apart by the screen's longer side
 * doubles the zoom), only once they are more than about 3 cm apart, and moves the page by whole pixels each step, so
 * the page lags the fingers, ignores a pinch that starts with them close together, and drifts from them. Here a pinch
 * starts once the fingers' spread changes by more than the touch slop, wherever they are, and from then until they
 * lift, the zoom and position are set after every move, over whatever Jetpack's own handling did with it, from where
 * the pinch started. Jetpack still handles everything else, double-tap-and-drag zoom included, since there the
 * fingers don't hold the page.
 */
@SuppressLint("ViewConstructor")
class JetpackView(context: Context) : JetpackPdfView(context) {
  /** How far the fingers' spread has to change for a pinch. */
  private val slop = ViewConfiguration.get(context).scaledTouchSlop

  /** Where the pinch, or its last change of fingers, started; or the fingers' first place, before the pinch starts. */
  private var start: PinchStart? = null

  /** Whether the fingers are pinching, not only scrolling with two fingers. */
  private var pinching = false

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent?): Boolean {
    event?.let(::touching)
    val before = Pinched(zoom, scrollX, scrollY)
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

  /** After Jetpack handled [event], having been at [before]. */
  private fun touched(event: MotionEvent, before: Pinched) {
    val fingers = fingers(event)
    if (event.actionMasked != MotionEvent.ACTION_MOVE || fingers == null) {
      return
    }
    if (!pinching && startsPinch(start, fingers, slop)) {
      // From here, so the page doesn't jump by the slop.
      pinching = true
      start = PinchStart(fingers, before.zoom, before.scrollX, before.scrollY)
    }
    val start = start
    if (pinching && start != null) {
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

/** Whether [fingers] spread or closed by more than [slop] pixels since [start]: none means they are only scrolling. */
internal fun startsPinch(start: PinchStart?, fingers: Fingers, slop: Int): Boolean =
  start != null && abs(fingers.spread - start.fingers.spread) > slop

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
