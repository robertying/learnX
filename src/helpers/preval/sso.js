(function () {
  'use strict';

  // Holds the password: only ever run on the login server that asks for it,
  // over HTTPS. The web view may follow a link to another of Tsinghua's
  // sites, whose scripts could read the fields this fills.
  if (
    window.location.protocol !== 'https:' ||
    window.location.hostname !== 'id.tsinghua.edu.cn'
  ) {
    return true;
  }

  const sendToReactNative = (type, data) => {
    window?.ReactNativeWebView?.postMessage?.(JSON.stringify({ type, data }));
  };

  // Intercept XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this._url = url;
    this._method = method;
    return origOpen.apply(this, [method, url, ...rest]);
  };

  XMLHttpRequest.prototype.send = function (body) {
    if (
      this._url === '/b/doubleAuth/personal/saveFinger' &&
      typeof body === 'string'
    ) {
      const params = new URLSearchParams(body);
      params.set('fingerprint', '${fingerPrint}');
      params.set('deviceName', '${deviceName}');
      // oxlint-disable-next-line learnx/no-han-outside-translations -- form value the SSO server expects
      params.set('radioVal', '是');
      body = params.toString();
    }

    this._body = body;
    this.addEventListener('load', () => {
      // sendToReactNative('XHR_RESPONSE', {
      //   method: this._method,
      //   url: this._url,
      //   status: this.status,
      //   requestBody: this._body,
      //   response: this.responseText,
      // });
    });

    // sendToReactNative('XHR_REQUEST', {
    //   method: this._method,
    //   url: this._url,
    //   body: body,
    // });
    return origSend.apply(this, [body]);
  };

  const setupLoginPage = () => {
    const usernameInput = document.querySelector('input#i_user');
    const passwordInput = document.querySelector('input#i_pass');

    // Exit if ANY of the key elements for the login page are not yet rendered.
    // This ensures we act only when the form is fully loaded.
    if (!usernameInput || !passwordInput) {
      return false;
    }

    // Populate username and password fields.
    usernameInput.value = '${username}';
    usernameInput.readOnly = true;

    passwordInput.value = '${password}';
    passwordInput.readOnly = true;

    return true; // Return true only when all tasks for this page are complete.
  };

  /**
   * Overrides the jQuery submit function to intercept form data.
   * This allows capturing form submissions for external processing in React Native.
   */
  const overrideJQuerySubmit = () => {
    // Ensure jQuery is loaded and has not already been overridden.
    if (window.jQuery && !window.jQuery.fn.submit.isOverridden) {
      // Store a reference to the original submit function.
      const originalSubmit = window.jQuery.fn.submit;

      // Redefine the submit function.
      window.jQuery.fn.submit = function () {
        const formElement = this[0]; // 'this' is the jQuery object; this[0] is the DOM element.

        const fingerPrintField = formElement.querySelector(
          '[name="fingerPrint"]',
        );
        if (fingerPrintField) {
          fingerPrintField.value = '${fingerPrint}';
        }

        const singleLoginField = formElement.querySelector(
          '[name="singleLogin"]',
        );
        if (singleLoginField && !singleLoginField.checked) {
          singleLoginField.click();
        }

        const formData = new FormData(formElement);
        const requestBody = Object.fromEntries(formData.entries());

        // Post the captured data to the React Native WebView.
        sendToReactNative('JQUERY_SUBMIT', {
          formId: formElement.id,
          requestBody: requestBody,
        });

        // Call the original submit function to allow the form submission to proceed.
        return originalSubmit.apply(this, arguments);
      };

      // Add a flag to prevent re-applying the override.
      window.jQuery.fn.submit.isOverridden = true;
    }
  };

  // Set up an interval to check for jQuery and apply the submit override once available.
  const jqueryChecker = setInterval(() => {
    if (window.jQuery) {
      clearInterval(jqueryChecker);
      overrideJQuerySubmit();
    }
  }, 100);

  // The page also offers logging in by scanning a National Network Identity
  // QR code (实名认证登录, data-id "smrz") or with a passkey (无密码登录,
  // "webAuthn"); the tabs keep these ids in English too. learnX logs in again
  // by itself with the username and password it saved, and reads the device
  // fingerprint from the password form (data-id "theform") when it's sent, so
  // those two tabs are hidden.
  const HIDDEN_TAB_IDS = ['smrz', 'webAuthn'];
  const buildTabSelector = (ids, suffix = '') =>
    ids.map(id => '.dttab > [data-id="' + id + '"]' + suffix).join(', ');
  const hideOtherLoginMethods = () => {
    const style = document.createElement('style');
    style.textContent =
      buildTabSelector(HIDDEN_TAB_IDS) + ' { display: none !important; }';
    (document.head || document.documentElement).appendChild(style);
  };

  /** Switches to the password form when the page opened on a hidden tab. */
  const showPasswordForm = () => {
    if (document.querySelector(buildTabSelector(HIDDEN_TAB_IDS, '.active'))) {
      document.querySelector(buildTabSelector(['theform']))?.click();
    }
  };

  const runAllTasks = () => {
    showPasswordForm();
    setupLoginPage();
  };

  hideOtherLoginMethods();

  // Run the custom script on page change.
  const observer = new MutationObserver(() => {
    observer.disconnect();
    runAllTasks();
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  runAllTasks();

  return true;
})();
