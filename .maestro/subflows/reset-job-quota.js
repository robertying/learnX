// Forgets the jobs the app ran in the background (/reset-job-quota in
// scripts/e2e/e2e-adb.mjs).
http.get(`${ADB_URL}/reset-job-quota?package=${encodeURIComponent(APP_ID)}`);
