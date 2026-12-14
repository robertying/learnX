// Asks scripts/e2e/e2e-adb.mjs whether the device's calendar has (FOUND
// 'true') or no longer has an event with one of the names in TITLE in its
// title and LOCATION, when it isn't empty, in its location.
const location = typeof LOCATION === 'string' ? LOCATION : '';
const response = http.get(
  `${ADB_URL}/events?title=${encodeURIComponent(TITLE)}&location=${encodeURIComponent(location)}&found=${FOUND}`,
);
output.calendarAsExpected = response.body === 'true';
