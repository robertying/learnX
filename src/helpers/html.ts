import { getScriptNonce } from 'helpers/webContent';
import { isAndroid, isApple, isElectron } from 'helpers/platform';

const darkMode = require('./preval/darkMode.preval.js');

const csrfLinks = require('./preval/csrfLinks.preval.js');

const katexStyles = require('./preval/katexStyles.preval.js');

const katex = require('./preval/katex.preval.js');

const linkTaps = require('./preval/linkTaps.preval.js');

const imagePlaceholders = require('./preval/imagePlaceholders.preval.js');

/**
 * Whether the content has math for KaTeX's auto-render, using its default
 * delimiters ($$...$$, \(...\), \[...\] and \begin{...} environments).
 */
export const hasMath = (content: string) =>
  /\$\$|\\\(|\\\[|\\begin\{/.test(content);

/** Whether the content has images, which get placeholders while they load. */
const hasImages = (content: string) => /<img\b/i.test(content);

export interface WebViewTemplateColors {
  dark: boolean;
  backgroundColor: string;
  textColor: string;
  /** Links, in the app's tint instead of the browser's blue. */
  linkColor?: string;
}

/**
 * The language screen readers read the content in: Chinese when it has any
 * Chinese characters, English otherwise (an English course's notices).
 */
const detectContentLanguage = (content: string) =>
  /\p{Script=Han}/u.test(content) ? 'zh-Hans' : 'en';

/**
 * Wraps course-site HTML (notice and assignment descriptions) into a page for
 * AutoHeightWebView, without margins of its own: the page sits in a form row,
 * which has them. KaTeX (~300 KB) is only inlined when the content has
 * math and image placeholders only when it has images, and dark mode is a
 * small script (`preval/darkMode.js`). Links and sources on Web Learning get
 * the session's `csrfToken`.
 */
export const getWebViewTemplate = (
  content: string,
  csrfToken: string,
  colors?: WebViewTemplateColors,
) => {
  const math = hasMath(content);
  const images = hasImages(content);
  const dark = colors?.dark ?? false;
  const nonce = getScriptNonce();
  return `
  <!DOCTYPE html>
  <html lang="${detectContentLanguage(content)}">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta http-equiv="Content-Security-Policy" content="upgrade-insecure-requests; script-src 'nonce-${nonce}'; form-action 'none'" />
      <style>
        body {
          margin: 0px;
          padding: 0px;${
            // The Body text style, which follows Dynamic Type like the rest
            // of the app. Android's WebView follows the font scale itself
            // and draws sans-serif already; Chromium's own default is serif.
            isApple()
              ? '\n          font: -apple-system-body;'
              : isElectron()
                ? '\n          font-family: system-ui, sans-serif;'
                : ''
          }
        }
        /* As tall as the content, over any styles it brings: the web view
           takes the page's height (preval/contentHeight.js). */
        html, body {
          height: auto !important;
          min-height: 0 !important;
          max-height: none !important;
          overflow: visible !important;
        }
        #root {
          width: 100%;
          /* Wide tables and images scroll sideways. */
          overflow: auto;
          /* Holds what the content positions, which is measured with it. */
          position: relative;
          /* A long URL wraps instead of running off the edge. */
          overflow-wrap: anywhere;
        }
        #root > p:first-child {
          margin-top: 0px;
        }
        #root > p:last-child {
          margin-bottom: 0px;
        }
        /* An image keeps its own shape and fits the width. Web Learning's
           editor writes the size it was given inline, which can be wider
           than the screen or not match the picture. */
        img {
          max-width: 100% !important;
          height: auto !important;
        }${
          images
            ? `
        /* An image still loading (preval/imagePlaceholders.js): a soft
           block that breathes, in the image's shape when it has one. The
           first color is for web views without color-mix(). */
        img.learnx-image-loading {
          background-color: rgba(128, 128, 128, 0.2);
          background-color: color-mix(in srgb, currentColor 18%, transparent);
          border-radius: 6px;
          animation: learnx-image-loading 1s ease-in-out infinite alternate;
        }
        img.learnx-image-unsized {
          width: 100%;
          height: 8em !important;
        }
        @keyframes learnx-image-loading {
          to {
            opacity: 0.6;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          img.learnx-image-loading {
            animation: none;
          }
        }`
            : ''
        }${
          colors?.linkColor
            ? `
        a {
          color: ${colors.linkColor};
        }`
            : ''
        }
      </style>
      ${
        dark
          ? `
      <style>
        :root {
          color-scheme: dark;
        }
        html, body {
          background-color: ${colors?.backgroundColor};
          color: ${colors?.textColor};
        }
      </style>
      `
          : ''
      }
      ${math ? `<style>${katexStyles}</style>` : ''}
      <script nonce="${nonce}">
        ${csrfLinks}
        document.addEventListener('DOMContentLoaded', function () {
          addCSRFTokenToLinks(
            document,
            ${JSON.stringify(csrfToken)},
            document.baseURI
          );
        });
      </script>
      ${math ? `<script nonce="${nonce}">${katex}</script>` : ''}${
        isAndroid() || isElectron()
          ? `
      <script nonce="${nonce}">
        ${linkTaps}
        reportLinkTaps(
          document,
          function (message) {
            window.ReactNativeWebView.postMessage(message);
          },
          ${JSON.stringify(nonce)}
        );
      </script>`
          : ''
      }
    </head>
    <body>
      <div id="root">
        ${
          content.replace(/\\mbox/g, '\\text') // katex doesn't support \mbox
        }
      </div>
      ${
        math
          ? `
      <script nonce="${nonce}">
        renderMathInElement(document.querySelector("#root"), {
          throwOnError: false
        });
      </script>
      `
          : ''
      }
      ${
        dark
          ? `
      <script nonce="${nonce}">
        ${darkMode}
        applyDarkMode(document.querySelector("#root"), ${JSON.stringify(colors?.backgroundColor ?? '')});
      </script>
      `
          : ''
      }
      ${
        images
          ? `
      <script nonce="${nonce}">
        // After dark mode, which would otherwise darken the placeholders'
        // color into the page's and keep it once the images load.
        ${imagePlaceholders}
        showImagePlaceholders(document.querySelector("#root"));
      </script>
      `
          : ''
      }
    </body>
  </html>
`;
};
