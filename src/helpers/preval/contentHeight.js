// Runs in the notice / assignment web view (see
// components/AutoHeightWebView.tsx), so plain browser JS. Inlined at build
// time by contentHeight.preval.js.

/**
 * The room under content that scrolls sideways, in CSS pixels, for a scroll
 * bar drawn over the content (Apple's, Android's), which would cover the last
 * line.
 */
var OVERLAY_BAR_ROOM = 12;

var HEIGHTS = ['height', 'minHeight', 'maxHeight'];

/** Whether a length follows the viewport's size (`100vh`, `calc(50dvh - 1px)`). */
function isViewportLength(value) {
  return /\d(?:[sld]?v(?:h|b|min|max))\b/i.test(value || '');
}

/**
 * Lets the content under `root` take its full height, since the page around
 * the web view is what scrolls. A box that the content scrolls inside a set
 * height shows everything instead. A height that follows the viewport goes
 * away: the viewport is as tall as the content, so each would keep growing
 * the other.
 */
function freeContentHeights(root) {
  var elements = root.querySelectorAll('[style]');
  for (var i = 0; i < elements.length; i++) {
    var style = elements[i].style;
    var scrolls = /auto|scroll/.test(style.overflowY);
    for (var j = 0; j < HEIGHTS.length; j++) {
      var name = HEIGHTS[j];
      if (
        isViewportLength(style[name]) ||
        (scrolls && name !== 'minHeight' && style[name])
      ) {
        style[name] = '';
      }
    }
  }
}

/**
 * The height of the page's content, with `root` (the page's own wrapper) made
 * tall enough to hold what sticks out of it: `root` scrolls wide content
 * sideways, which in CSS makes it scroll vertically too once anything
 * overflows it, such as an image in a paragraph with a set height.
 *
 * It measures the content rather than the viewport: the client/scroll height
 * of the document's element is never smaller than the web view, so it could
 * not shrink once the content reflows into fewer lines.
 */
function measureContentHeight(doc) {
  var root = doc.getElementById('root');
  if (root) {
    // Its own height first, so it can shrink again.
    root.style.minHeight = '';
    // Its horizontal scroll bar, where that takes room, is on top.
    var bar = root.offsetHeight - root.clientHeight;
    var isOverlayBar = root.scrollWidth > root.clientWidth && bar === 0;
    if (isOverlayBar || root.scrollHeight > root.clientHeight) {
      root.style.minHeight =
        root.scrollHeight + (isOverlayBar ? OVERLAY_BAR_ROOM : bar) + 'px';
    }
  }
  var html = doc.documentElement;
  var body = doc.body;
  return Math.ceil(
    Math.max(
      html ? html.getBoundingClientRect().height : 0,
      body ? body.getBoundingClientRect().height : 0,
      body ? body.scrollHeight : 0,
    ),
  );
}

if (typeof module === 'object' && module.exports) {
  module.exports = {
    isViewportLength,
    freeContentHeights,
    measureContentHeight,
  };
}
