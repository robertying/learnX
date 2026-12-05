package io.robertying.learnx.pdf

import android.annotation.SuppressLint
import android.content.Context
import android.view.MotionEvent
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt
import androidx.pdf.view.PdfView as JetpackPdfView

/**
 * Jetpack's `PdfView`, with a two-finger pinch that keeps the page under the fingers: spreading them to twice as far
 * apart as they touched down zooms in twice as much, and bringing them back zooms out to where it was.
 *
 * Jetpack's viewer zooms by how many pixels the fingers moved instead (moving them apart by the screen's longer side
 * doubles the zoom), so the page lags the fingers: on a phone, spreading them from 2 to 4 cm apart zooms in about 1.3
 * times. Here its own gesture handling still runs, scrolling and settling included; after each event of a pinch that
 * it zoomed for, the zoom is set again to the zoom the pinch started at times how much the fingers spread since they
 * touched down, around the point between them. As with iOS's pinch, the page catches up at once with what the fingers
 * moved before the pinch was recognized. Double-tap-and-drag zoom is left as Jetpack has it, since there the fingers
 * don't hold the page.
 */
@SuppressLint("ViewConstructor")
class JetpackView(context: Context) : JetpackPdfView(context) {
  /** The fingers on the view when the pinch, or its last change of fingers, started, and the zoom then. */
  private var start: PinchStart? = null

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent?): Boolean {
    if (event == null) {
      return super.onTouchEvent(event)
    }
    when (event.actionMasked) {
      // Another finger counts from where it lands; a lifted one no longer counts.
      MotionEvent.ACTION_POINTER_DOWN,
      MotionEvent.ACTION_POINTER_UP -> start = fingers(event)?.let { PinchStart(it.spread, zoom) }
      MotionEvent.ACTION_DOWN,
      MotionEvent.ACTION_UP,
      MotionEvent.ACTION_CANCEL -> start = null
    }
    val before = zoom
    val handled = super.onTouchEvent(event)
    val start = start
    val fingers = fingers(event)
    // Only where Jetpack zoomed for this event: two fingers may be scrolling instead.
    if (event.actionMasked == MotionEvent.ACTION_MOVE && start != null && fingers != null && zoom != before) {
      followFingers(pinchedZoom(start.zoom, fingers.spread / start.spread, minZoom, maxZoom), fingers)
    }
    return handled
  }

  private fun followFingers(target: Float, fingers: Fingers) {
    val zoomed = zoom
    if (target == zoomed) {
      return
    }
    zoom = target
    scrollBy(
      scrollForZoom(zoomed, target, fingers.focusX, scrollX),
      scrollForZoom(zoomed, target, fingers.focusY, scrollY),
    )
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

/** A pinch's start: how far apart the fingers were and the zoom then. */
private data class PinchStart(val spread: Float, val zoom: Float)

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

/** The zoom for fingers that spread by [scale] since a pinch started at [zoom], kept within the limits. */
internal fun pinchedZoom(zoom: Float, scale: Float, minZoom: Float, maxZoom: Float): Float =
  (zoom * scale).coerceIn(minZoom, maxZoom)

/**
 * How far to scroll along one axis, in pixels, so that the content at [pivot] (a view coordinate) stays there when the
 * zoom goes from [from] to [to], with the view scrolled to [scroll]. Jetpack's view draws content at `content * zoom -
 * scroll`.
 */
internal fun scrollForZoom(from: Float, to: Float, pivot: Float, scroll: Int): Int {
  val content = (pivot + scroll) / from
  return (content * to - scroll - pivot).roundToInt()
}
