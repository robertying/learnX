// Runs the app's scheduled jobs now (/run-jobs in scripts/e2e/e2e-adb.mjs).
output.ranJobs =
  http.get(`${ADB_URL}/run-jobs?package=${encodeURIComponent(APP_ID)}`).body ===
  'true';
