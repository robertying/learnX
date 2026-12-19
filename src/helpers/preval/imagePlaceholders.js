// Runs in the notice / assignment web view (see helpers/html.ts), so plain
// browser JS. Inlined at build time by imagePlaceholders.preval.js.

var LOADING_CLASS = 'learnx-image-loading';
var UNSIZED_CLASS = 'learnx-image-unsized';

/** A length in pixels, as Web Learning's editor writes it (`380px` or `380`). */
function pixels(value) {
  var match = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/.exec(value || '');
  return match ? Number(match[1]) : 0;
}

/**
 * The shape an image will have, from the size the editor gave it inline or in
 * its attributes, or null when it doesn't give both sides in pixels.
 */
function imageRatio(img) {
  var width = pixels(img.style.width) || pixels(img.getAttribute('width'));
  var height = pixels(img.style.height) || pixels(img.getAttribute('height'));
  return width > 0 && height > 0 ? width + ' / ' + height : null;
}

/**
 * Shows a placeholder in place of each image under `root` that is still
 * loading: an image takes no room until it loads, since the page's styles
 * override the editor's height. The placeholder takes the image's shape when
 * the editor gave one, a fixed height otherwise, and goes away once the image
 * loads or fails.
 */
function showImagePlaceholders(root) {
  var images = root.querySelectorAll('img');
  for (var i = 0; i < images.length; i++) {
    var img = images[i];
    if (img.complete) {
      continue;
    }
    var ratio = imageRatio(img);
    if (ratio) {
      img.style.aspectRatio = ratio;
    } else {
      img.classList.add(UNSIZED_CLASS);
    }
    img.classList.add(LOADING_CLASS);
  }

  // load and error don't bubble, so they're caught on the way down.
  function done(event) {
    var loaded = event.target;
    if (!loaded.classList || !loaded.classList.contains(LOADING_CLASS)) {
      return;
    }
    loaded.classList.remove(LOADING_CLASS, UNSIZED_CLASS);
    loaded.style.aspectRatio = '';
  }
  root.addEventListener('load', done, true);
  root.addEventListener('error', done, true);
}

if (typeof module === 'object' && module.exports) {
  module.exports = { imageRatio, showImagePlaceholders };
}
