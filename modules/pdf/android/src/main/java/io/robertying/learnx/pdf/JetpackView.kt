package io.robertying.learnx.pdf

import android.annotation.SuppressLint
import android.content.Context
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import kotlin.math.roundToInt
import androidx.pdf.view.PdfView as JetpackPdfView

/**
 * Jetpack's `PdfView`, with a two-finger pinch that keeps the page under the fingers: spreading them to twice as far
 * apart zooms in twice as much, and bringing them back zooms out to where it was.
 *
 * Jetpack's viewer zooms by how many pixels the fingers moved instead (moving them apart by the screen's longer side
 * doubles the zoom), so the page lags the fingers: on a phone, spreading them from 2 to 4 cm apart zooms in about 1.3
 * times. Here its own gesture handling still runs, scrolling and settling included; after each step of a pinch it
 * zoomed, the zoom is set again to follow the fingers around the same point. Double-tap-and-drag zoom is left as
 * Jetpack has it, since there the fingers don't hold the page.
 */
@SuppressLint("ViewConstructor")
class JetpackView(context: Context) : JetpackPdfView(context) {
  /** How much the fingers' spread changed in the event being handled, and around what point. */
  private var step: PinchStep? = null

  private val pinch =
    ScaleGestureDetector(
        context,
        object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
          override fun onScale(detector: ScaleGestureDetector): Boolean {
            step = PinchStep(detector.scaleFactor, detector.focusX, detector.focusY)
            return true
          }
        },
      )
      .apply { isQuickScaleEnabled = false }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent?): Boolean {
    if (event == null) {
      return super.onTouchEvent(event)
    }
    step = null
    pinch.onTouchEvent(event)
    val before = zoom
    val handled = super.onTouchEvent(event)
    val step = step
    // Only where Jetpack zoomed for this event: it may be scrolling, selecting text or dragging the scroll bar instead.
    if (step != null && zoom != before) {
      followFingers(before, step)
    }
    return handled
  }

  private fun followFingers(before: Float, step: PinchStep) {
    val target = pinchedZoom(before, step.scale, minZoom, maxZoom)
    val zoomed = zoom
    if (target == zoomed) {
      return
    }
    zoom = target
    scrollBy(
      scrollForZoom(zoomed, target, step.focusX, scrollX),
      scrollForZoom(zoomed, target, step.focusY, scrollY),
    )
  }
}

/** One step of a pinch: the fingers' spread changed by [scale] around ([focusX], [focusY]) in the view. */
internal data class PinchStep(val scale: Float, val focusX: Float, val focusY: Float)

/** The zoom after a pinch step that changed the fingers' spread by [scale], from [zoom], kept within the limits. */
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
