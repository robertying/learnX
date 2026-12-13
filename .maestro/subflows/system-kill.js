// Asks scripts/e2e/e2e-adb.mjs to end the app in the background as the
// system does, until its process is gone. Each ask waits up to 8 s, within
// the HTTP client's timeout; a job the app runs in the background (a widget
// update) can keep it alive for most of a minute.
output.killed = false;
for (let i = 0; i < 12 && !output.killed; i++) {
  output.killed =
    http.get(`${ADB_URL}/kill?package=${encodeURIComponent(APP_ID)}`).body ===
    'true';
}
