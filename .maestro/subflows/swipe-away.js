// Asks scripts/e2e/e2e-adb.mjs to close the app as swiping it away does, and
// whether its task and process are gone.
output.swipedAway =
  http.get(`${ADB_URL}/swipe-away?package=${encodeURIComponent(APP_ID)}`)
    .body === 'true';
